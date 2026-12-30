// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineMasterData, isListQueryContract } from '@northmes/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const ID = '01920000-0000-7000-8000-000000000001';

/** A register of the fixture module tools at company or plant scope, with one own field. */
function gauges(own: Record<string, z.ZodType> = { size: z.int().min(1).optional() }) {
  return defineMasterData({
    module: 'tools',
    entity: 'Gauge',
    resource: 'gauges',
    label: 'gauge',
    permission: 'tools.gauge',
    scopes: ['company', 'plant'],
    fields: z.object(own),
    output: { size: z.int().nullable() },
  });
}

/** The gauge register, built once, since its output schema registers the component ToolsGauge. */
const gauge = gauges();

/** A register of the fixture module tools at plant scope only. */
const fixtures = defineMasterData({
  module: 'tools',
  entity: 'Fixture',
  resource: 'fixtures',
  label: 'fixture',
  permission: 'tools.fixture',
  scopes: ['plant'],
  fields: z.object({}),
  output: {},
});

describe('defineMasterData', () => {
  it('#69 a company-only create accepts company settings and rejects a plant scope', () => {
    const register = defineMasterData({
      module: 'tools',
      entity: 'Brand',
      resource: 'brands',
      label: 'brand',
      permission: 'tools.brand',
      scopes: ['company'],
      fields: z.object({}),
      output: {},
    });
    const input = { id: ID, code: 'B', name: 'Brand' };
    const { create, node, operations } = register;
    expect(create.input.safeParse({ ...input, scope: 'plant' }).success).toBe(false);
    expect(create.input.parse(input)).toEqual(input);
    expect(create.input.parse({ ...input, companyId: ID }).companyId).toBe(ID);
    expect(create.input.shape).not.toHaveProperty('scope');
    expect(node.shape).not.toHaveProperty('scope');
    expect(create.description).toContain('Creates a brand at the company.');
    expect(operations.scope).toBe('companyOrPlant');
    expect(operations.operations.create.rest).toMatchObject({ method: 'POST' });
    const schema = z.toJSONSchema(operations.operations.create.contract.input, { io: 'input' });
    expect(schema.properties).toHaveProperty('companyId');
    expect(schema.properties).not.toHaveProperty('scope');
    expect(schema.additionalProperties).toBe(false);
    const target = { id: ID, expectedVersion: 1, scope: 'plant' };
    expect(register.update.input.safeParse({ ...input, ...target }).success).toBe(false);
    expect(register.archive.input.safeParse(target).success).toBe(false);
    expect(register.restore.input.safeParse(target).success).toBe(false);
  });

  it("#66 names a register's commands and queries after its module and entity, each with the permission of its action", () => {
    const { create, update, archive, restore, find, get } = gauge;

    expect(
      [create, update, archive, restore, find, get].map(({ name, permission }) => [
        name,
        permission,
      ]),
    ).toEqual([
      ['tools.createGauge', 'tools.gauge:create'],
      ['tools.updateGauge', 'tools.gauge:update'],
      ['tools.archiveGauge', 'tools.gauge:archive'],
      ['tools.restoreGauge', 'tools.gauge:archive'],
      ['tools.findGauges', 'tools.gauge:read'],
      ['tools.getGauge', 'tools.gauge:read'],
    ]);
  });

  it('#66 a create takes the trimmed code and name, the own fields, the client id and the scope to write at', () => {
    const { create } = gauge;

    const input = create.input.parse({
      id: ID,
      code: ' G-1 ',
      name: ' Gauge ',
      size: 3,
      scope: 'plant',
    });

    expect(input).toEqual({ id: ID, code: 'G-1', name: 'Gauge', size: 3, scope: 'plant' });
    expect(create.input.safeParse({ id: ID, code: 'G-1', name: 'Gauge' }).success).toBe(false);
  });

  it('#66 refuses an empty code and a code over 32 characters with the message the form shows', () => {
    const { fields } = gauge;

    const empty = fields.safeParse({ code: ' ', name: 'Gauge' });
    const long = fields.safeParse({ code: 'G'.repeat(33), name: 'Gauge' });

    expect(empty.error?.issues[0]?.message).toBe('Enter a code.');
    expect(long.error?.issues[0]?.message).toBe('Code can be 1 to 32 characters. It has 33.');
  });

  it('#66 a plant-only register has no scope input, and its operations run at a plant', () => {
    const shape = Object.keys(fixtures.create.input.shape).sort();

    expect(shape).toEqual(['code', 'id', 'name', 'translations']);
    expect(fixtures.operations.scope).toBe('plant');
    expect(gauge.operations.scope).toBe('companyOrPlant');
  });

  it('#965 a plant-only register has no REST routes, since REST serves a plant operation under /plants/{plant}/', () => {
    const routes = Object.values(fixtures.operations.operations).map(({ rest }) => rest);

    expect(routes).toEqual([false, false, false, false, false, false]);
  });

  it('#66 an update names the row by id and version, and takes no scope, since a row stays where it was made', () => {
    const { update } = gauge;

    expect(Object.keys(update.input.shape).sort()).toEqual([
      'code',
      'expectedVersion',
      'id',
      'name',
      'size',
      'translations',
    ]);
  });

  it("#66 the output answers the kit's fields, the scope level and the own fields, as the component <Module><Entity>", () => {
    const { node } = gauge;
    const answer = node.parse({
      id: ID,
      code: 'G-1',
      name: 'Gauge',
      translations: [],
      version: 1,
      archivedAt: null,
      updatedAt: '2026-10-31T12:00:00Z',
      scope: 'company',
      size: null,
    });

    expect(answer).toMatchObject({ code: 'G-1', scope: 'company', size: null });
    expect(z.globalRegistry.get(node)?.id).toBe('ToolsGauge');
  });

  it('#66 lists by code with search over code and name, archived rows hidden, as find answers it', () => {
    const { list, find } = gauge;

    expect(list).toMatchObject({
      name: 'Gauge',
      defaultOrderBy: ['code'],
      search: ['code', 'name'],
      archivable: true,
    });
    expect(Object.keys(list.sortFields).sort()).toEqual(['code', 'name', 'updatedAt']);
    expect(isListQueryContract(find)).toBe(true);
  });

  it('#66 declares the REST family under the resource, and no agent tool', () => {
    const { operations } = gauge;

    expect(
      Object.fromEntries(
        Object.entries(operations.operations).map(([key, { rest, tool }]) => [
          key,
          rest && `${rest.method} ${rest.path} ${rest.status} ${tool}`,
        ]),
      ),
    ).toEqual({
      find: 'GET gauges 200 false',
      get: 'GET gauges/{id} 200 false',
      create: 'POST commands/create-gauge 201 false',
      update: 'POST commands/update-gauge 200 false',
      archive: 'POST commands/archive-gauge 200 false',
      restore: 'POST commands/restore-gauge 200 false',
    });
  });

  it.each(['code', 'name', 'scope', 'id', 'companyId'])(
    "#66 throws on an own field named %s, which is the kit's",
    (field) => {
      expect(() => gauges({ [field]: z.string() })).toThrow(
        `Register tools.Gauge: field ${field} is the kit's own`,
      );
    },
  );

  it('#66 a register whose plural is not its name with an s names its list after the plural it gives', () => {
    const equipment = defineMasterData({
      module: 'tools',
      entity: 'Equipment',
      plural: 'EquipmentList',
      resource: 'equipment',
      label: 'item of equipment',
      pluralLabel: 'items of equipment',
      article: 'an',
      permission: 'tools.equipment',
      scopes: ['plant'],
      fields: z.object({}),
      output: {},
    });

    expect(equipment.find.name).toBe('tools.findEquipmentList');
    expect(equipment.plural).toBe('EquipmentList');
    expect(equipment.pluralLabel).toBe('items of equipment');
    expect(equipment.create.description).toMatch(/^Creates an item of equipment at/);
  });

  it('#66 a plural that is the entity throws, since the list field would take the name of the field that reads one row', () => {
    expect(() =>
      defineMasterData({
        module: 'tools',
        entity: 'Lift',
        plural: 'Lift',
        resource: 'lifts',
        label: 'lift',
        permission: 'tools.lift',
        scopes: ['plant'],
        fields: z.object({}),
        output: {},
      }),
    ).toThrow('Register tools.Lift: the plural Lift is the entity');
  });

  it('#965 a filter field that takes the name of a list argument throws', () => {
    expect(() =>
      defineMasterData({
        module: 'tools',
        entity: 'Hoist',
        resource: 'hoists',
        label: 'hoist',
        permission: 'tools.hoist',
        scopes: ['plant'],
        fields: z.object({}),
        output: {},
        filters: { search: z.string() },
      }),
    ).toThrow("Register tools.Hoist: filter search is the list's own argument");
  });

  it("#965 a register's filter fields are declared on its list and taken by its find", () => {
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

    expect(Object.keys(clamps.list.filters ?? {})).toEqual(['isOpen']);
    expect(clamps.find.input.parse({ isOpen: true })).toMatchObject({ isOpen: true });
    expect(clamps.find.input.safeParse({ isOpen: 'yes' }).success).toBe(false);
  });
});
