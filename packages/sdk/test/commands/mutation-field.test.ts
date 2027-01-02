// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import type { TestingModule } from '@nestjs/testing';
import { defineCommandContract, translations } from '@northmes/contracts';
import {
  COMMAND_BUS,
  type Command,
  type CommandBus,
  commandInput,
  defineCommand,
  parseCommandInput,
  registerCommand,
  type TargetRow,
} from '@northmes/sdk/commands';
import { CycleTimeUnit, DurationUnit } from '@northmes/sdk/graphql';
import { execute, type GraphQLSchema, parse, print, printSchema, visit } from 'graphql';
import type { Transaction } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PlanningModule, ReleaseProductionOrder } from '../fixtures/commands/planning.ts';
import { buildSchema } from '../fixtures/graphql/schema.ts';

const ORDER_ID = '01920000-0000-7000-8000-000000000001';

/**
 * Records every command it gets and runs its handler, as the bus does after its own steps. The
 * fixture's target and handler read no table, so they get a stand-in for the transaction.
 */
class FakeCommandBus implements CommandBus {
  readonly calls: { readonly command: Command; readonly input: unknown }[] = [];

  async run<Input, Result, Target extends TargetRow | undefined>(
    command: Command<Input, Result, Target>,
    input: Input,
  ): Promise<Result> {
    this.calls.push({ command, input });
    const tx = {} as Transaction<unknown>;
    const context = {
      tx,
      plantId: undefined,
      require: () => undefined,
      publish: async () => undefined,
    };
    const target = (await command.target?.load((input as { id: string }).id, context)) as Target;
    return command.handle(input, { ...context, target });
  }
}

const opened: TestingModule[] = [];

/** The schema's SDL without descriptions, so a test compares the shape of its types alone. */
function shapeOf(schema: GraphQLSchema): string {
  const strip = (node: object) => ({ ...node, description: undefined });
  return print(
    visit(parse(printSchema(schema)), {
      ObjectTypeDefinition: strip,
      InputObjectTypeDefinition: strip,
      EnumTypeDefinition: strip,
      ScalarTypeDefinition: strip,
      FieldDefinition: strip,
      InputValueDefinition: strip,
      EnumValueDefinition: strip,
    }),
  );
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((moduleRef) => moduleRef.close()));
});

/** Builds planning's schema the way the host does, with a fake bus under COMMAND_BUS. */
async function buildPlanningSchema() {
  const bus = new FakeCommandBus();
  @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
  class FakeCommandsModule {}
  const { schema, moduleRef } = await buildSchema([
    { module: FakeCommandsModule, global: true },
    PlanningModule,
  ]);
  opened.push(moduleRef);
  return { schema, sdl: shapeOf(schema), bus };
}

const RELEASE = parse(`
  mutation ($input: PlanningReleaseProductionOrderInput!) {
    planningReleaseProductionOrder(input: $input) { id status }
  }
`);

/** Sends planningReleaseProductionOrder to the schema, as the server does for a client. */
function release(schema: GraphQLSchema, input: Record<string, unknown>) {
  return execute({
    schema,
    document: RELEASE,
    variableValues: { input },
    contextValue: { loaders: new Map() },
  });
}

describe('defineCommand', () => {
  it("E05-S01 defineCommand for planning.releaseProductionOrder adds Mutation.planningReleaseProductionOrder with the contract's input and expectedVersion as Int", async () => {
    const { schema } = await buildPlanningSchema();
    const mutation = schema.getMutationType()?.getFields().planningReleaseProductionOrder;
    const input = schema.getType('PlanningReleaseProductionOrderInput');
    const fields = input && 'getFields' in input ? input.getFields() : {};

    expect(mutation?.args.map((arg) => `${arg.name}: ${arg.type}`)).toEqual([
      'input: PlanningReleaseProductionOrderInput!',
    ]);
    expect(String(mutation?.type)).toBe('ProductionOrder!');
    expect(Object.values(fields).map((field) => `${field.name}: ${field.type}`)).toEqual([
      'expectedVersion: Int!',
      'id: ID!',
      'note: String!',
      'quantity: Float!',
    ]);
  });

  it('E02-S04 the generated field sends the parsed input to the command bus', async () => {
    const { schema, bus } = await buildPlanningSchema();

    const result = await release(schema, {
      id: ORDER_ID,
      expectedVersion: 1,
      note: '  Rush order  ',
      quantity: 120,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      planningReleaseProductionOrder: { id: ORDER_ID, status: 'released' },
    });
    // The contract trims note, so the bus gets the parsed input and not the one the client sent.
    expect(bus.calls).toEqual([
      {
        command: ReleaseProductionOrder.command,
        input: { id: ORDER_ID, expectedVersion: 1, note: 'Rush order', quantity: 120 },
      },
    ]);
  });

  it('E02-S04 an input that fails the contract never reaches the bus', async () => {
    const { schema, bus } = await buildPlanningSchema();

    // GraphQL accepts any string as an ID; the contract wants a uuid.
    const result = await release(schema, {
      id: 'po-1',
      expectedVersion: 1,
      note: 'Rush order',
      quantity: 120,
    });

    expect(result.data).toBeNull();
    expect(result.errors?.map((error) => error.extensions.code)).toEqual(['BAD_USER_INPUT']);
    expect(bus.calls).toEqual([]);
  });

  it('E05-S01 an input that fails the contract returns BAD_USER_INPUT and core.invalid_input with a fieldErrors entry per Zod issue', async () => {
    const { schema } = await buildPlanningSchema();

    const result = await release(schema, {
      id: 'a',
      expectedVersion: 0,
      note: 'Rush order',
      quantity: 120,
    });

    expect(result.errors?.map(({ extensions }) => extensions)).toEqual([
      {
        code: 'BAD_USER_INPUT',
        errorCode: 'core.invalid_input',
        fieldErrors: [
          { path: ['id'], message: 'Invalid UUID', code: 'invalid_format' },
          {
            path: ['expectedVersion'],
            message: 'Too small: expected number to be >=1',
            code: 'too_small',
          },
        ],
      },
    ]);
  });

  it('E05-S06 the generated input carries an optional string as a nullable String and a list of strings as [String!]!, and a null optional string reaches the bus as absent', async () => {
    const contract = defineCommandContract({
      name: 'planning.tagProductionOrders',
      target: 'none',
      fields: z.object({ tags: z.array(z.string()), note: z.string().optional() }),
      permission: 'planning.productionOrder:tag',
    });
    const handled: unknown[] = [];
    const TagProductionOrders = defineCommand(contract, {
      returns: () => Boolean,
      handle: async (input) => {
        handled.push(input);
        return true;
      },
    });
    const bus = new FakeCommandBus();
    @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
    class FakeCommandsModule {}
    @Module({ providers: [TagProductionOrders] })
    class TagModule {}
    const { schema, moduleRef } = await buildSchema([
      { module: FakeCommandsModule, global: true },
      // Planning's fixture brings the Query root that a schema needs.
      PlanningModule,
      TagModule,
    ]);
    opened.push(moduleRef);
    const tag = (input: Record<string, unknown>) =>
      execute({
        schema,
        document: parse(`mutation ($input: PlanningTagProductionOrdersInput!) {
          planningTagProductionOrders(input: $input)
        }`),
        variableValues: { input },
        contextValue: { loaders: new Map() },
      });

    const withNote = await tag({ tags: ['rush', 'export'], note: 'Call first' });
    const withNullNote = await tag({ tags: [], note: null });
    const withoutNote = await tag({ tags: ['rush'] });

    expect(shapeOf(schema)).toContain(
      'input PlanningTagProductionOrdersInput {\n  note: String\n  tags: [String!]!\n}',
    );
    expect([withNote.errors, withNullNote.errors, withoutNote.errors]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(handled).toEqual([
      { tags: ['rush', 'export'], note: 'Call first' },
      { tags: [] },
      { tags: ['rush'] },
    ]);
  });

  it('ADR0073-W2 the generated input carries a boolean as Boolean!, an optional boolean as Boolean and an optional list of strings as [String!], and nulls for them reach the bus as absent', async () => {
    const contract = defineCommandContract({
      name: 'planning.flagProductionOrders',
      target: 'none',
      fields: z.object({
        urgent: z.boolean(),
        late: z.boolean().optional(),
        tags: z.array(z.string()).optional(),
      }),
      permission: 'planning.productionOrder:flag',
    });
    const handled: unknown[] = [];
    const FlagProductionOrders = defineCommand(contract, {
      returns: () => Boolean,
      handle: async (input) => {
        handled.push(input);
        return true;
      },
    });
    const bus = new FakeCommandBus();
    @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
    class FakeCommandsModule {}
    @Module({ providers: [FlagProductionOrders] })
    class FlagModule {}
    const { schema, moduleRef } = await buildSchema([
      { module: FakeCommandsModule, global: true },
      PlanningModule,
      FlagModule,
    ]);
    opened.push(moduleRef);
    const flag = (input: Record<string, unknown>) =>
      execute({
        schema,
        document: parse(`mutation ($input: PlanningFlagProductionOrdersInput!) {
          planningFlagProductionOrders(input: $input)
        }`),
        variableValues: { input },
        contextValue: { loaders: new Map() },
      });

    const full = await flag({ urgent: true, late: false, tags: ['rush'] });
    const nulls = await flag({ urgent: false, late: null, tags: null });

    expect(shapeOf(schema)).toContain(
      'input PlanningFlagProductionOrdersInput {\n  late: Boolean\n  tags: [String!]\n  urgent: Boolean!\n}',
    );
    expect([full.errors, nulls.errors]).toEqual([undefined, undefined]);
    expect(handled).toEqual([{ urgent: true, late: false, tags: ['rush'] }, { urgent: false }]);
  });

  it('the generated mutation, its input type and its fields carry the descriptions of the contract and its Zod fields', async () => {
    const contract = defineCommandContract({
      name: 'planning.holdProductionOrder',
      description: 'Holds a production order until someone releases it.',
      target: 'existing',
      fields: z.object({ note: z.string().describe('Why the order is held.').optional() }),
      permission: 'planning.productionOrder:hold',
    });
    const HoldProductionOrder = defineCommand(contract, {
      returns: () => Boolean,
      target: {
        entity: 'Production order',
        scopeOf: async (_id, { plantId }) => plantId,
        load: async (id, { plantId }) => ({ id, version: 1, scope_id: plantId ?? '' }),
      },
      handle: async () => true,
    });
    @Module({
      providers: [{ provide: COMMAND_BUS, useValue: new FakeCommandBus() }],
      exports: [COMMAND_BUS],
    })
    class FakeCommandsModule {}
    @Module({ providers: [HoldProductionOrder] })
    class HoldModule {}
    const { schema, moduleRef } = await buildSchema([
      { module: FakeCommandsModule, global: true },
      PlanningModule,
      HoldModule,
    ]);
    opened.push(moduleRef);
    const mutation = schema.getMutationType()?.getFields().planningHoldProductionOrder;
    const input = schema.getType('PlanningHoldProductionOrderInput');
    const fields = input && 'getFields' in input ? input.getFields() : {};

    expect(mutation?.description).toBe('Holds a production order until someone releases it.');
    expect(mutation?.args[0]?.description).toBe(
      'The input of the command planning.holdProductionOrder.',
    );
    expect(input?.description).toBe('The input of planningHoldProductionOrder.');
    expect(
      Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.description])),
    ).toEqual({
      expectedVersion:
        'The version of the entity that the change was made on; the command is refused when the entity has changed since.',
      id: 'The id of the entity the command changes.',
      note: 'Why the order is held.',
    });
  });

  it('ADR0073-W3 the generated input carries an optional 32-bit integer as Int, and a null for it reaches the bus as absent', async () => {
    const contract = defineCommandContract({
      name: 'planning.flagProductionOrders',
      target: 'none',
      fields: z.object({ expectedVersion: z.int32().min(1).optional() }),
      permission: 'planning.productionOrder:flag',
    });
    const handled: unknown[] = [];
    const FlagProductionOrders = defineCommand(contract, {
      returns: () => Boolean,
      handle: async (input) => {
        handled.push(input);
        return true;
      },
    });
    const bus = new FakeCommandBus();
    @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
    class FakeCommandsModule {}
    @Module({ providers: [FlagProductionOrders] })
    class FlagModule {}
    const { schema, moduleRef } = await buildSchema([
      { module: FakeCommandsModule, global: true },
      PlanningModule,
      FlagModule,
    ]);
    opened.push(moduleRef);
    const flag = (input: Record<string, unknown>) =>
      execute({
        schema,
        document: parse(`mutation ($input: PlanningFlagProductionOrdersInput!) {
          planningFlagProductionOrders(input: $input)
        }`),
        variableValues: { input },
        contextValue: { loaders: new Map() },
      });

    const given = await flag({ expectedVersion: 3 });
    const nulls = await flag({ expectedVersion: null });

    expect(shapeOf(schema)).toContain(
      'input PlanningFlagProductionOrdersInput {\n  expectedVersion: Int\n}',
    );
    expect([given.errors, nulls.errors]).toEqual([undefined, undefined]);
    expect(handled).toEqual([{ expectedVersion: 3 }, {}]);
  });

  it('E06-S04 the generated input carries translations as the shared TranslationInput list, and a null for an optional one reaches the bus as absent', async () => {
    const contract = defineCommandContract({
      name: 'planning.nameProductionOrder',
      target: 'none',
      fields: z.object({ translations: translations.optional() }),
      permission: 'planning.productionOrder:name',
    });
    const handled: unknown[] = [];
    const NameProductionOrder = defineCommand(contract, {
      returns: () => Boolean,
      handle: async (input) => {
        handled.push(input);
        return true;
      },
    });
    const bus = new FakeCommandBus();
    @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
    class FakeCommandsModule {}
    @Module({ providers: [NameProductionOrder] })
    class NameModule {}
    const { schema, moduleRef } = await buildSchema([
      { module: FakeCommandsModule, global: true },
      PlanningModule,
      NameModule,
    ]);
    opened.push(moduleRef);
    const name = (input: Record<string, unknown>) =>
      execute({
        schema,
        document: parse(`mutation ($input: PlanningNameProductionOrderInput!) {
          planningNameProductionOrder(input: $input)
        }`),
        variableValues: { input },
        contextValue: { loaders: new Map() },
      });

    const given = await name({
      translations: [{ field: 'name', locale: 'EN-gb', text: ' Flange ' }],
    });
    const nulls = await name({ translations: null });

    const sdl = shapeOf(schema);
    expect(sdl).toContain(
      'input PlanningNameProductionOrderInput {\n  translations: [TranslationInput!]\n}',
    );
    expect(sdl).toContain(
      'input TranslationInput {\n  field: String!\n  locale: String!\n  text: String!\n}',
    );
    expect([given.errors, nulls.errors]).toEqual([undefined, undefined]);
    expect(handled).toEqual([
      { translations: [{ field: 'name', locale: 'en-GB', text: 'Flange' }] },
      {},
    ]);
  });

  it('shares measured inputs across required and optional fields and passes the entered units to the bus', async () => {
    const cycle = z.object({
      value: z.number().positive(),
      unit: z.enum(['MINUTE', 'SECOND', 'PIECES_PER_MINUTE', 'PIECES_PER_HOUR']),
    });
    const duration = z.object({ unit: z.enum(['HOUR', 'SECOND', 'MINUTE']), value: z.number() });
    const contract = defineCommandContract({
      name: 'planning.setTimes',
      target: 'none',
      fields: z.object({
        cycle,
        alternate: cycle.optional(),
        lead: duration,
        retool: duration.optional(),
      }),
      permission: 'planning.productionOrder:update',
    });
    const SetTimes = defineCommand(contract, { returns: () => Boolean, handle: async () => true });
    const bus = new FakeCommandBus();
    @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
    class FakeCommandsModule {}
    @Resolver()
    class TimeReads {
      @Query(() => String)
      selectedUnits(
        @Args('cycle', { type: () => CycleTimeUnit }) cycle: CycleTimeUnit,
        @Args('duration', { type: () => DurationUnit }) duration: DurationUnit,
      ) {
        return `${cycle} ${duration}`;
      }
    }
    @Module({ providers: [SetTimes, TimeReads] })
    class TimesModule {}
    const { schema, moduleRef } = await buildSchema([
      { module: FakeCommandsModule, global: true },
      PlanningModule,
      TimesModule,
    ]);
    opened.push(moduleRef);
    const sdl = shapeOf(schema);
    expect(sdl).toContain(
      'input PlanningSetTimesInput {\n  alternate: CycleTimeInput\n  cycle: CycleTimeInput!\n  lead: DurationInput!\n  retool: DurationInput\n}',
    );
    expect(sdl).toContain('input CycleTimeInput {\n  unit: CycleTimeUnit!\n  value: Float!\n}');
    expect(sdl).toContain('input DurationInput {\n  unit: DurationUnit!\n  value: Float!\n}');
    expect(sdl).toContain('selectedUnits(cycle: CycleTimeUnit!, duration: DurationUnit!): String!');
    const setTimes = (input: unknown) =>
      execute({
        schema,
        document: parse(
          `mutation ($input: PlanningSetTimesInput!) { planningSetTimes(input: $input) }`,
        ),
        variableValues: { input },
        contextValue: { loaders: new Map() },
      });
    const input = {
      cycle: { value: 420, unit: 'PIECES_PER_HOUR' },
      lead: { value: 1.5, unit: 'HOUR' },
    };
    expect((await setTimes({ ...input, alternate: null })).errors).toBeUndefined();
    const populated = {
      ...input,
      alternate: { value: 12, unit: 'SECOND' },
      retool: { value: 20, unit: 'MINUTE' },
    };
    expect((await setTimes(populated)).errors).toBeUndefined();
    expect((await setTimes({ ...input, retool: input.cycle })).errors).toBeDefined();
    expect(
      (await setTimes({ ...input, cycle: { value: 0, unit: 'SECOND' } })).errors?.[0]?.extensions,
    ).toMatchObject({ code: 'BAD_USER_INPUT', fieldErrors: [{ path: ['cycle', 'value'] }] });
    expect(bus.calls.map((call) => call.input)).toEqual([input, populated]);
  });

  it('refuses lookalikes of measured fields at registration', () => {
    const unit = z.enum(['SECOND', 'MINUTE', 'HOUR']);
    const value = z.number();
    const fields = {
      arbitrary: z.object({ value, unit: z.string() }),
      subset: z.object({ value, unit: z.enum(['SECOND', 'MINUTE']) }),
      different: z.object({ value, unit: z.enum(['SECOND', 'MINUTE', 'DAY']) }),
      extraUnit: z.object({ value, unit: z.enum(['SECOND', 'MINUTE', 'HOUR', 'DAY']) }),
      wrongValue: z.object({ value: z.string(), unit }),
      optionalValue: z.object({ value: value.optional(), unit }),
      optionalUnit: z.object({ value, unit: unit.optional() }),
      extraField: z.object({ value, unit, note: z.string().optional() }),
      openEnded: z.object({ value, unit }).catchall(z.string()),
    };
    for (const [field, schema] of Object.entries(fields)) {
      const contract = defineCommandContract({
        name: 'planning.setTimes',
        target: 'none',
        fields: z.object({ [field]: schema }),
        permission: 'planning.productionOrder:update',
      });
      expect(() => commandInput(contract), field).toThrow(`input field ${field} is unsupported`);
    }
  });

  it('ADR0073-W2 registerCommand gives a provider whose command carries the handler and adds no Mutation field', async () => {
    const contract = defineCommandContract({
      name: 'planning.flagProductionOrders',
      target: 'none',
      fields: z.object({ urgent: z.boolean() }),
      permission: 'planning.productionOrder:flag',
    });
    const handle = async () => true;
    const FlagProductionOrders = registerCommand(contract, { handle });
    const bus = new FakeCommandBus();
    @Module({ providers: [{ provide: COMMAND_BUS, useValue: bus }], exports: [COMMAND_BUS] })
    class FakeCommandsModule {}
    @Module({ providers: [FlagProductionOrders] })
    class FlagModule {}
    const { sdl, moduleRef } = await (async () => {
      const built = await buildSchema([
        { module: FakeCommandsModule, global: true },
        PlanningModule,
        FlagModule,
      ]);
      return { sdl: printSchema(built.schema), moduleRef: built.moduleRef };
    })();
    opened.push(moduleRef);

    expect(FlagProductionOrders.command).toMatchObject({ contract, handle });
    expect(sdl).not.toContain('planningFlagProductionOrders');
  });

  it('ADR0073-W2 commandInput names the input type of a command once, and parseCommandInput drops null optional fields and refuses an input that fails the contract with BAD_USER_INPUT', () => {
    const contract = defineCommandContract({
      name: 'planning.noteProductionOrder',
      target: 'none',
      fields: z.object({ note: z.string().min(1), late: z.boolean().optional() }),
      permission: 'planning.productionOrder:note',
    });

    expect(commandInput(contract)).toBe(commandInput(contract));
    expect(commandInput(contract).name).toBe('PlanningNoteProductionOrderInput');
    expect(parseCommandInput(contract, { note: 'Call first', late: null })).toEqual({
      note: 'Call first',
    });
    expect(() => parseCommandInput(contract, { note: '' })).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(/^Invalid input for planning.noteProductionOrder: note:/),
        extensions: expect.objectContaining({ code: 'BAD_USER_INPUT' }),
      }),
    );
  });

  it('E05-S01 a validator cannot echo a rejected value in the GraphQL message or field errors', () => {
    const contract = defineCommandContract({
      name: 'planning.noteProductionOrder',
      target: 'none',
      fields: z.object({
        note: z.string().superRefine((value, ctx) => {
          ctx.addIssue({ code: 'custom', message: `Rejected: ${value}` });
        }),
      }),
      permission: 'planning.productionOrder:note',
    });
    expect(() => parseCommandInput(contract, { note: 'private-marker' })).toThrow(
      expect.objectContaining({
        message: 'Invalid input for planning.noteProductionOrder: note: Invalid value.',
        extensions: expect.objectContaining({
          errorCode: 'core.invalid_input',
          fieldErrors: [{ path: ['note'], code: 'custom', message: 'Invalid value.' }],
        }),
      }),
    );
  });

  it.each([
    ['reasonText', 'private-marker'],
    ['pin', '0425'],
    ['name', 'Jo'],
  ])('E05-S01 a cross-field check cannot echo %s in the GraphQL response', (key, value) => {
    const contract = defineCommandContract({
      name: 'planning.noteProductionOrder',
      target: 'none',
      fields: z.object({ note: z.string(), [key]: z.string() }).superRefine((data, ctx) => {
        ctx.addIssue({ code: 'custom', path: ['note'], message: `Rejected: ${data[key]}` });
      }),
      permission: 'planning.productionOrder:note',
    });
    expect(() => parseCommandInput(contract, { note: 'example', [key]: value })).toThrow(
      expect.objectContaining({ message: expect.stringContaining('note: Invalid value.') }),
    );
  });

  it('E05-S01 a transformed value and numeric PIN stay out of both validation messages', () => {
    const contract = defineCommandContract({
      name: 'planning.noteProductionOrder',
      target: 'none',
      fields: z
        .object({ note: z.string().toUpperCase(), pin: z.int() })
        .superRefine((data, ctx) => {
          ctx.addIssue({ code: 'custom', path: ['note'], message: `${data.note}: ${data.pin}` });
        }),
      permission: 'planning.productionOrder:note',
    });
    expect(() => parseCommandInput(contract, { note: 'private-marker', pin: 5678 })).toThrow(
      expect.objectContaining({
        message: 'Invalid input for planning.noteProductionOrder: note: Invalid value.',
        extensions: expect.objectContaining({
          fieldErrors: [{ path: ['note'], code: 'custom', message: 'Invalid value.' }],
        }),
      }),
    );
  });

  it('E05-S01 defineCommand refuses a contract field of a kind the generated input cannot carry, naming it', () => {
    const fieldsWith = {
      note: z.object({ note: z.number().optional() }),
      count: z.object({ count: z.int() }),
    };

    for (const [field, fields] of Object.entries(fieldsWith)) {
      const contract = defineCommandContract({
        name: 'planning.flagProductionOrders',
        target: 'none',
        fields,
        permission: 'planning.productionOrder:flag',
      });
      expect(
        () => defineCommand(contract, { returns: () => Boolean, handle: async () => true }),
        field,
      ).toThrow(`Command planning.flagProductionOrders: input field ${field} is unsupported.`);
    }
  });

  it('E05-S01 defineCommand refuses a command on an existing entity without the target that the bus checks expectedVersion on', () => {
    const contract = defineCommandContract({
      name: 'planning.flagProductionOrder',
      target: 'existing',
      fields: z.object({}),
      permission: 'planning.productionOrder:flag',
    });

    expect(() =>
      defineCommand(contract, { returns: () => Boolean, handle: async () => true }),
    ).toThrow(
      'Command planning.flagProductionOrder changes an existing entity, so its definition needs target, which the command bus loads to check expectedVersion (ADR 0012)',
    );
  });

  it('E05-S06 defineCommand hands the bus the scope hook of a command without a target', () => {
    const contract = defineCommandContract({
      name: 'planning.createCalendar',
      target: 'new',
      fields: z.object({}),
      permission: 'planning.calendar:create',
    });
    const scope = async () => ORDER_ID;

    const { command } = defineCommand(contract, {
      returns: () => Boolean,
      scope,
      handle: async () => true,
    });

    expect(command.scope).toBe(scope);
  });

  it('E05-S06 defineCommand refuses a scope hook on a command on an existing entity, whose row names the scope', () => {
    const contract = defineCommandContract({
      name: 'planning.flagProductionOrder',
      target: 'existing',
      fields: z.object({}),
      permission: 'planning.productionOrder:flag',
    });

    expect(() =>
      defineCommand(contract, {
        returns: () => Boolean,
        target: {
          entity: 'Production order',
          scopeOf: async () => ORDER_ID,
          load: async () => undefined,
        },
        scope: async () => ORDER_ID,
        handle: async () => true,
      }),
    ).toThrow(
      'Command planning.flagProductionOrder changes an existing entity, whose row names the scope the bus checks its permission at, so its definition takes no scope (ADR 0012)',
    );
  });
});
