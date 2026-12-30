// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUIDv7 } from 'node:crypto';
import { givenCompany, hostFactory, signIn, signInAt } from '@northmes/backend/testing';
import { warehouses } from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import {
  createTestApp,
  gqlClient,
  masterDataContract,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrincipalService } from '../../../src/modules/core/core/access/principal.service.ts';
import {
  activeWarehouseIdsForPlanning,
  lockWarehouseForPlanning,
  readIn,
  requestScope,
} from '../../../src/modules/core/public-api.ts';
import { runAs } from '../../../src/principal.ts';
import { givenMasterDataPlace } from '../../fixtures/master-data-place.ts';

const create = `mutation ($input: CoreCreateWarehouseInput!) {
  coreCreateWarehouse(input: $input) { id code plantId version }
}`;
const update = `mutation ($input: CoreUpdateWarehouseInput!) {
  coreUpdateWarehouse(input: $input) { plantId version }
}`;
const archive = `mutation ($input: CoreArchiveWarehouseInput!) { coreArchiveWarehouse(input:$input){version} }`;
const restore = `mutation ($input: CoreRestoreWarehouseInput!) { coreRestoreWarehouse(input:$input){version} }`;
const read = `query ($id: ID!, $companyId: ID) {
  coreWarehouse(id: $id, companyId: $companyId) { plantId version }
  coreWarehouses(companyId: $companyId) { totalCount edges { node { code } } }
}`;

describe('company warehouses', () => {
  const db = useTestDatabase();
  let app: TestApp;
  beforeAll(async () => {
    app = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });

  const givenPlace = () => givenMasterDataPlace(app, db.ownerUrl, 'core.warehouse:read');
  masterDataContract(warehouses, {
    story: 'E06-S07',
    given: givenPlace,
    mappedToPlantA: true,
    ownFields: async ({ plantA }) => ({ plantId: plantA }),
  });

  async function given() {
    const place = await givenPlace();
    const input = {
      id: randomUUIDv7(),
      name: 'Stores',
      code: 'WH',
      companyId: place.company,
      plantId: place.plantA,
    };
    return { ...place, input };
  }

  it('planning sees only requested active warehouses mapped to the plant', async () => {
    const { companySettings, input, plantA, plantB, company } = await given();
    const { userId } = await signIn(app.app, db.ownerUrl, [
      { scopeId: company, permissions: ['core.warehouse:read'] },
    ]);
    const principal = await app.app.get(PrincipalService).forUser(userId);
    const database: ScopedDatabase<unknown> = app.app.get(DATABASE);
    const lookup = (plant: string, ids: string[]) =>
      runAs(principal, () =>
        readIn(requestScope('core.warehouse:read', company), () =>
          database.transaction((tx) => activeWarehouseIdsForPlanning(tx, plant, ids)),
        ),
      );
    expect((await companySettings.send(create, { input })).errors).toBeUndefined();
    expect(await lookup(plantA, [input.id])).toEqual([input.id]);
    expect(await lookup(plantB, [input.id])).toEqual([]);
    expect(await lookup(plantA, [randomUUIDv7()])).toEqual([]);
    expect(await lookup(plantA, [])).toEqual([]);
    expect(
      (await companySettings.send(archive, { input: { id: input.id, expectedVersion: 1 } })).errors,
    ).toBeUndefined();
    expect(await lookup(plantA, [input.id])).toEqual([]);
  });

  it('holds a shared mapping lock through commit without company write scope', async () => {
    const { companySettings, input, plantA, company } = await given();
    expect((await companySettings.send(create, { input })).errors).toBeUndefined();
    const { userId } = await signIn(app.app, db.ownerUrl, [
      { scopeId: company, permissions: ['core.warehouse:read'] },
    ]);
    const principal = await app.app.get(PrincipalService).forUser(userId);
    const database: ScopedDatabase<unknown> = app.app.get(DATABASE);
    const { pending } = await runAs(principal, () => {
      const { principal: reader } = requestScope('core.warehouse:read', company);
      return runAs({ ...reader, writeScopes: [plantA] }, () =>
        database.transaction(async (tx) => {
          expect(await lockWarehouseForPlanning(tx, plantA, input.id)).toBe(true);
          const pending = companySettings.send(archive, {
            input: { id: input.id, expectedVersion: 1 },
          });
          const deadline = Date.now() + 3000;
          while (
            !(
              await sql`select 1 from pg_stat_activity where datname=current_database()
          and pg_backend_pid()=any(pg_blocking_pids(pid))`.execute(tx)
            ).rows.length
          ) {
            if (Date.now() > deadline)
              throw new Error('Warehouse archive did not wait for the planning transaction');
            await sql`select pg_stat_clear_snapshot()`.execute(tx);
          }
          return { pending };
        }),
      );
    });
    expect((await pending).data?.coreArchiveWarehouse).toEqual({ version: 2 });
  });

  it('E06-S07 a writer in two companies cannot mix their plants or replay a create id across companies', async () => {
    const first = await givenCompany(db.ownerUrl);
    const second = await givenCompany(db.ownerUrl);
    const { authorization } = await signIn(
      app.app,
      db.ownerUrl,
      [first, second].map(({ company }) => ({
        scopeId: company,
        permissions: ['core.warehouse:read', 'core.warehouse:create', 'core.warehouse:update'],
      })),
    );
    const client = gqlClient(await app.app.getUrl(), { headers: { authorization } });
    const id = randomUUIDv7();
    const fields = { id, code: 'WH', name: 'Stores' };
    const input = {
      ...fields,
      companyId: first.company,
      plantId: first.plants[0],
    };
    expect((await client.send(create, { input })).data?.coreCreateWarehouse).toMatchObject({
      id,
      version: 1,
    });
    expect(
      (
        await client.send(update, {
          input: { ...fields, expectedVersion: 1, plantId: second.plants[0] },
        })
      ).errors?.[0]?.extensions?.errorCode,
    ).toBe('core.crossScopeReference');
    const unchanged = await client.send(read, { id, companyId: first.company });
    expect(unchanged.data?.coreWarehouse).toEqual({ plantId: first.plants[0], version: 1 });
    const replay = await client.send(create, {
      input: { ...input, companyId: second.company, plantId: second.plants[0] },
    });
    expect(replay.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    expect(JSON.stringify(replay)).not.toContain(first.plants[0]);
  });

  it('E06-S07 archive and restore require company permission even for a writer at the mapped plant', async () => {
    const { companySettings, input, plantA } = await given();
    const writer = gqlClient(await app.app.getUrl(), {
      headers: await signInAt(app.app, db.ownerUrl, plantA),
    });
    const { id } = input;
    expect((await companySettings.send(create, { input })).errors).toBeUndefined();
    const active = { input: { id, expectedVersion: 1 } };
    const archived = { input: { id, expectedVersion: 2 } };
    expect((await writer.send(archive, active)).errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
      errorCode: 'core.forbidden',
    });
    expect((await writer.send(read, { id })).data?.coreWarehouses).toEqual({
      totalCount: 1,
      edges: [{ node: { code: 'WH' } }],
    });
    expect((await companySettings.send(archive, active)).data?.coreArchiveWarehouse).toEqual({
      version: 2,
    });
    expect((await writer.send(restore, archived)).errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
      errorCode: 'core.forbidden',
    });
    expect((await writer.send(read, { id })).data?.coreWarehouses).toEqual({
      totalCount: 0,
      edges: [],
    });
    expect((await companySettings.send(restore, archived)).data?.coreRestoreWarehouse).toEqual({
      version: 3,
    });
  });

  it('E06-S07 the company reserves an archived code across plants and rejects a stale restore', async () => {
    const { companySettings, input, plantB, otherCompany } = await given();
    const { id, companyId } = input;
    expect((await companySettings.send(create, { input })).errors).toBeUndefined();
    expect(
      (await companySettings.send(read, { id, companyId: otherCompany })).errors?.[0]?.extensions
        ?.errorCode,
    ).toBe('core.forbidden');
    const original = { input: { id, expectedVersion: 1 } };
    expect((await companySettings.send(archive, original)).data?.coreArchiveWarehouse).toEqual({
      version: 2,
    });
    expect((await companySettings.send(read, { id, companyId })).data?.coreWarehouses).toEqual({
      totalCount: 0,
      edges: [],
    });
    expect(
      (
        await companySettings.send(create, {
          input: { ...input, id: randomUUIDv7(), plantId: plantB, code: 'wh' },
        })
      ).errors?.[0]?.extensions?.errorCode,
    ).toBe('core.code_taken');
    expect((await companySettings.send(restore, original)).errors?.[0]?.extensions?.errorCode).toBe(
      'core.version_conflict',
    );
    expect(
      (await companySettings.send(restore, { input: { id, expectedVersion: 2 } })).data
        ?.coreRestoreWarehouse,
    ).toEqual({ version: 3 });
  });

  it('E06-S07 remapping moves list, count and lookup visibility together, even for an admin at a plant', async () => {
    const { companySettings, companyAdmin, plantAdminB, readerA, plantB, input } = await given();
    const { id, code, name, companyId } = input;
    expect((await companySettings.send(create, { input })).errors).toBeUndefined();
    const visible = (plantId: string, version: number) => ({
      coreWarehouse: { plantId, version },
      coreWarehouses: { totalCount: 1, edges: [{ node: { code } }] },
    });
    const hidden = { coreWarehouse: null, coreWarehouses: { totalCount: 0, edges: [] } };
    expect((await readerA.send(read, { id })).data).toEqual(visible(input.plantId, 1));
    expect((await plantAdminB.send(read, { id })).data).toEqual(hidden);
    const change = { id, code, name, plantId: plantB, expectedVersion: 1 };
    expect((await readerA.send(update, { input: change })).errors?.[0]?.extensions?.errorCode).toBe(
      'core.forbidden',
    );
    expect(
      (await companyAdmin.send(update, { input: change })).errors?.[0]?.extensions?.errorCode,
    ).toBe('core.crossScopeReference');
    expect(
      (await companySettings.send(update, { input: change })).data?.coreUpdateWarehouse,
    ).toEqual({ plantId: plantB, version: 2 });
    expect(
      (await companySettings.send(update, { input: { ...change, plantId: input.plantId } }))
        .errors?.[0]?.extensions?.errorCode,
    ).toBe('core.version_conflict');
    expect((await companyAdmin.send(read, { id })).data).toEqual(hidden);
    expect((await companyAdmin.send(update, { input: change })).errors?.[0]?.extensions?.code).toBe(
      'NOT_FOUND',
    );
    expect((await companySettings.send(read, { id, companyId })).data).toEqual(visible(plantB, 2));
    expect((await plantAdminB.send(read, { id })).data).toEqual(visible(plantB, 2));
  });

  it('E06-S07 only company writers can create and only at company scope for an authorized plant', async () => {
    const { companySettings, companyAdmin, plantAdminA, plantB, input } = await given();
    const other = await givenCompany(db.ownerUrl, { plants: 1 });
    expect((await plantAdminA.send(create, { input })).errors?.[0]?.extensions?.errorCode).toBe(
      'core.forbidden',
    );
    const invalid = await companyAdmin.send(create, { input: { ...input, scope: 'plant' } });
    expect(invalid.errors?.[0]?.message).toContain('Field "scope" is not defined');
    for (const [client, plantId] of [
      [companySettings, other.plants[0]],
      [companyAdmin, plantB],
    ] as const) {
      expect(
        (await client.send(create, { input: { ...input, plantId } })).errors?.[0]?.extensions
          ?.errorCode,
      ).toBe('core.crossScopeReference');
    }
    expect((await companySettings.send(create, { input })).data?.coreCreateWarehouse).toEqual({
      id: input.id,
      code: 'WH',
      plantId: input.plantId,
      version: 1,
    });
  });
});
