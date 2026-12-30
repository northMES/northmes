// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import 'reflect-metadata';
import { Field, ID, ObjectType } from '@nestjs/graphql';
import { defineEventContract, defineMasterData } from '@northmes/contracts';
import type { Command, CommandBus, HandlerContext } from '@northmes/sdk/commands';
import { defineList } from '@northmes/sdk/lists';
import { type MasterDataAccess, masterDataApi, masterDataService } from '@northmes/sdk/master-data';
import type { Transaction } from 'kysely';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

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
