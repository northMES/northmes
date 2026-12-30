// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { Field, ID, ObjectType } from '@nestjs/graphql';
import { defineMasterData } from '@northmes/contracts';
import type { CommandBus } from '@northmes/sdk/commands';
import { defineList } from '@northmes/sdk/lists';
import { type MasterDataAccess, masterDataApi, masterDataService } from '@northmes/sdk/master-data';
import { printSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildSchema } from '../fixtures/graphql/schema.ts';

/** A register of the fixture module tools at plant scope, whose list filters by isOpen. */
const clamps = defineMasterData({
  module: 'tools',
  entity: 'Clamp',
  resource: 'clamps',
  label: 'clamp',
  permission: 'tools.clamp',
  scopes: ['plant'],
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
const brandList = defineList(brands.list, { node: () => Brand });
const kit = masterDataService(brands, {
  ...options,
  table: 'tools.brand',
  columns: {},
  list: brandList,
  access: { ...access, requestCompany: async () => companyId },
});
describe('the master-data kit', () => {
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

  it('#69 checks create permission at the company in both a plant request and company settings', async () => {
    const { Service } = kit;
    const checked: (string | undefined)[] = [];
    for (const plantId of ['plant-a', undefined]) {
      const bus: CommandBus = {
        async run(command, input) {
          checked.push(await command.scope?.(input, { plantId, tx: {} as never }));
          throw new Error('stop after permission scope');
        },
      };
      const service = new Service({}, bus);
      await expect(
        service.create({
          id: '01920000-0000-7000-8000-000000000002',
          code: 'B',
          name: 'Brand',
          ...(plantId ? {} : { companyId }),
        }),
      ).rejects.toThrow('stop after permission scope');
    }
    expect(checked).toEqual([companyId, companyId]);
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
