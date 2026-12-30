// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import 'reflect-metadata';
import { Module, NotFoundException } from '@nestjs/common';
import { Field, ID, ObjectType } from '@nestjs/graphql';
import { defineEventContract, defineMasterData } from '@northmes/contracts';
import type { Command, CommandBus, HandlerContext } from '@northmes/sdk/commands';
import { defineList } from '@northmes/sdk/lists';
import { type MasterDataAccess, masterDataApi, masterDataService } from '@northmes/sdk/master-data';
import { printSchema } from 'graphql';
import type { Transaction } from 'kysely';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildSchema } from '../fixtures/graphql/schema.ts';

/** A register of the fixture module tools whose list filters by isOpen. */
const clamps = defineMasterData({
  module: 'tools',
  entity: 'Clamp',
  resource: 'clamps',
  label: 'clamp',
  permission: 'tools.clamp',
  scopes: ['company', 'plant'],
  fields: z.object({ isOpen: z.boolean().optional() }),
  output: { isOpen: z.boolean() },
  filters: { isOpen: z.boolean() },
});

@ObjectType('Clamp')
class Clamp {
  @Field(() => ID) id!: string;
}

const clampList = defineList(clamps.list, { node: () => Clamp });

/** An access port the factories only hold; these tests read nothing. */
const access = {} as MasterDataAccess<{ companyId: string; plantId: string | undefined }>;

const options = {
  table: 'tools.clamp',
  list: clampList,
  access,
  columns: { isOpen: 'is_open' },
  write: { create: () => ({}), update: () => ({}) },
};

@ObjectType('Brand')
class Brand {
  @Field(() => ID) id!: string;
}

const brands = defineMasterData({
  module: 'tools',
  entity: 'Brand',
  resource: 'brands',
  label: 'brand',
  permission: 'tools.brand',
  scopes: ['company'],
  fields: z.object({}),
  output: {},
});
const companyId = '01920000-0000-7000-8000-000000000001';
const brand = { id: '01920000-0000-7000-8000-000000000002', code: 'B', name: 'Brand' };
const brandChanged = defineEventContract({
  name: 'tools.brand.changed',
  entity: 'tools.brand',
  version: 1,
  data: z.object({}),
});
const brandList = defineList(brands.list, { node: () => Brand });
const kit = masterDataService(brands, {
  ...options,
  table: 'tools.brand',
  columns: {},
  list: brandList,
  access: { ...access, requestCompany: async () => companyId },
  changeEvent: brandChanged,
});

type BrandRow = typeof brand & { company_id: string; scope_id: string; version: number };

/** One visible row. A conflicting insert leaves it available to the handler's read. */
function brandRegister(plantId: string | undefined, existing?: BrandRow) {
  let saved = existing;
  const tx = {
    insertInto: () => ({
      values(values: Omit<BrandRow, 'version'>) {
        const insert = {
          onConflict: () => insert,
          returning: () => insert,
          async executeTakeFirst() {
            if (saved) return undefined;
            saved = { ...values, version: 7 };
            return { id: saved.id };
          },
        };
        return insert;
      },
    }),
    selectFrom() {
      let row = saved;
      const query = {
        select: () => query,
        where(column: keyof BrandRow, operator: '=', value: string) {
          if (operator !== '=' || row?.[column] !== value) row = undefined;
          return query;
        },
        whereRef(left: keyof BrandRow, operator: '=', right: keyof BrandRow) {
          if (operator !== '=' || row?.[left] !== row?.[right]) row = undefined;
          return query;
        },
        executeTakeFirst: async () => row,
      };
      return query;
    },
  } as unknown as Transaction<unknown>;
  const events: unknown[] = [];
  const checked: (string | undefined)[] = [];
  const bus = {
    async run(command: Command, input: unknown) {
      checked.push(await command.scope?.(input, { plantId, tx }));
      return command.handle(input, {
        tx,
        plantId,
        target: undefined,
        require: () => undefined,
        async publish(event, entity, data) {
          events.push({ event, entity, data });
        },
      });
    },
  } as CommandBus;
  return { service: new kit.Service({}, bus), events, checked };
}

describe('company-only registers', () => {
  it('#69 GraphQL offers companyId and no scope selector for a company-only create', async () => {
    const api = masterDataApi(kit, { type: () => Brand, list: brandList });
    @Module({ providers: [{ provide: kit.Service, useValue: {} }, ...api.providers] })
    class BrandsModule {}
    const { schema, moduleRef } = await buildSchema([BrandsModule]);
    try {
      const input = printSchema(schema).match(/input ToolsCreateBrandInput \{([^}]*)\}/)?.[1];
      expect(input).toContain('companyId: String');
      expect(input).not.toContain('scope:');
    } finally {
      await moduleRef.close();
    }
  });

  it('#69 a create retry cannot return a plant row in the same company or publish a change', async () => {
    const { service, events } = brandRegister('plant-a', {
      ...brand,
      company_id: companyId,
      scope_id: 'plant-a',
      version: 3,
    });
    await expect(service.create(brand)).rejects.toThrow(NotFoundException);
    expect(events).toEqual([]);
  });

  it('#69 a create retry cannot return another company’s row or publish a change', async () => {
    const otherCompany = '01920000-0000-7000-8000-000000000003';
    const { service, events } = brandRegister(undefined, {
      ...brand,
      company_id: otherCompany,
      scope_id: otherCompany,
      version: 5,
    });
    await expect(service.create({ ...brand, companyId })).rejects.toThrow(NotFoundException);
    expect(events).toEqual([]);
  });

  it.each([
    { request: 'a plant', plantId: 'plant-a' },
    { request: 'company settings', plantId: undefined },
  ])(
    '#69 from $request a create checks company permission and publishes once across a retry',
    async ({ plantId }) => {
      const { service, checked, events } = brandRegister(plantId);
      const input = plantId ? brand : { ...brand, companyId };
      const created = await service.create(input);
      expect(created).toMatchObject({ ...brand, version: 7 });
      expect(checked).toEqual([companyId]);
      expect(events).toEqual([
        { event: brandChanged, entity: { id: brand.id, version: 7, scopeId: companyId }, data: {} },
      ]);
      expect(await service.create(input)).toEqual(created);
      expect(events).toHaveLength(1);
    },
  );
});

const changed = defineEventContract({
  name: 'tools.clamp.changed',
  entity: 'tools.clamp',
  version: 1,
  data: z.object({}),
});
const id = '01920000-0000-7000-8000-000000000001';
const fields = { id, code: 'C1', name: 'Clamp' };

/** Run the register handlers with a company row and a request at one of its plants. */
function register(changeEvent?: typeof changed) {
  const { Service } = masterDataService(clamps, {
    ...options,
    access: { ...access, requestCompany: async () => 'company' },
    filter: (query) => query,
    changeEvent,
  });
  const events: unknown[] = [];
  let inserted = false;
  const insert = {
    values: () => insert,
    onConflict: () => insert,
    returning: () => insert,
    executeTakeFirst: async () => {
      if (inserted) return undefined;
      inserted = true;
      return { id };
    },
  };
  const row = { ...fields, version: 9 };
  const query = {
    select: () => query,
    where: () => query,
    set: () => query,
    execute: async () => [],
    executeTakeFirst: async () => row,
    executeTakeFirstOrThrow: async () => row,
  };
  const tx = {
    insertInto: () => insert,
    selectFrom: () => query,
    updateTable: () => query,
  } as unknown as Transaction<unknown>;
  const context: HandlerContext = {
    tx,
    plantId: 'plant',
    target: undefined,
    require: () => undefined,
    async publish(event, entity, data) {
      events.push({ event, entity, data });
    },
  };
  const bus = {
    run(command: Command, input: unknown) {
      const target = {
        scope_id: 'company',
        version: 4,
        archived_at: command.contract === clamps.restore ? new Date() : null,
      };
      return command.handle(input, { ...context, target });
    },
  } as CommandBus;
  return { service: new Service({}, bus), events };
}

describe('the master-data kit', () => {
  it('ADR 0014 a company create and its retry publish once at the saved version and scope', async () => {
    const { service, events } = register(changed);
    const input = { ...fields, scope: 'company' };
    await service.create(input);
    await service.create(input);
    expect(events).toEqual([
      { event: changed, entity: { id, version: 9, scopeId: 'company' }, data: {} },
    ]);
  });

  it.each(['update', 'archive', 'restore'] as const)(
    'ADR 0014 %s publishes the returned version at the locked row’s scope',
    async (action) => {
      const { service, events } = register(changed);
      const input = action === 'update' ? fields : { id };
      await service[action]({ ...input, expectedVersion: 4 });
      expect(events).toEqual([
        { event: changed, entity: { id, version: 9, scopeId: 'company' }, data: {} },
      ]);
    },
  );

  it('ADR 0014 a register without a change event publishes nothing', async () => {
    const { service, events } = register();
    expect(await service.create({ ...fields, scope: 'plant' })).toMatchObject({ id });
    expect(events).toEqual([]);
  });

  it('#965 a register whose list declares filter fields and that gives no filter hook throws', () => {
    expect(() => masterDataService(clamps, options)).toThrow(
      'Register tools.Clamp: its list declares filter fields, so it needs a filter',
    );
  });

  it('#965 the api of a register whose list declares filter fields and that gives no args throws', () => {
    const kit = masterDataService(clamps, { ...options, filter: (query) => query });

    expect(() => masterDataApi(kit, { type: () => Clamp, list: clampList })).toThrow(
      'Register tools.Clamp: its list declares filter fields, so its list field needs args',
    );
  });
});
