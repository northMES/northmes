// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUIDv7 } from 'node:crypto';
import { givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import { equipmentGroups } from '@northmes/core-contracts';
import {
  createTestApp,
  type GqlClient,
  gqlClient,
  type MasterDataPlace,
  masterDataContract,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { givenMasterDataPlace } from '../../fixtures/master-data-place.ts';

const createGroup = `mutation ($input: CoreCreateEquipmentGroupInput!) {
  coreCreateEquipmentGroup(input: $input) { id code scope color colorFrom version }
}`;

const updateGroup = `mutation ($input: CoreUpdateEquipmentGroupInput!) {
  coreUpdateEquipmentGroup(input: $input) { id color colorFrom version }
}`;

interface Group {
  readonly id: string;
  readonly code: string;
  readonly color: string;
  readonly colorFrom: string;
  readonly version: number;
}

describe('equipment groups', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;

  beforeAll(async () => {
    testApp = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await testApp.app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await testApp?.app.close();
  });

  /** The place of the contract suite, whose reader holds core.equipmentGroup:read. */
  function givenPlace(): Promise<MasterDataPlace> {
    return givenMasterDataPlace(testApp, db.ownerUrl, 'core.equipmentGroup:read');
  }

  masterDataContract(equipmentGroups, { story: 'E06-S04', given: givenPlace });

  it('E06-S04 returning an existing group on retry needs read permission', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plants[0] ?? '', permissions: ['core.equipmentGroup:create'] },
    ]);
    const client = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slugs[0] ?? '' },
    });
    const input = { id: randomUUIDv7(), code: 'ASM', name: 'Assembly', scope: 'plant' };
    const first = await client.send(createGroup, { input });
    expect(first.data?.coreCreateEquipmentGroup).toMatchObject({ id: input.id });
    const retry = await client.send(createGroup, { input });
    expect(retry.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
  });

  it('E06-S04 a company group retry at a plant accepts read permission at that plant', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { company, plants, slugs } = await givenCompany(db.ownerUrl);
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: company, permissions: ['core.equipmentGroup:create'] },
      { scopeId: plants[0] ?? '', permissions: ['core.equipmentGroup:read'] },
    ]);
    const client = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slugs[0] ?? '' },
    });
    const input = { id: randomUUIDv7(), code: 'ASM', name: 'Assembly', scope: 'company' };
    const first = await client.send(createGroup, { input });
    expect(first.data?.coreCreateEquipmentGroup).toMatchObject({ id: input.id, scope: 'company' });
    const retry = await client.send(createGroup, { input });
    expect(retry.data).toEqual(first.data);
  });

  it('E06-S04 a plant create retry cannot return a company group', async () => {
    const { companyAdmin, plantAdminA } = await givenPlace();
    const input = { id: randomUUIDv7(), code: 'ASM', name: 'Assembly' };
    const first = await companyAdmin.send(createGroup, { input: { ...input, scope: 'company' } });
    expect(first.data?.coreCreateEquipmentGroup).toMatchObject({ id: input.id, scope: 'company' });
    const allowed = await companyAdmin.send(createGroup, { input: { ...input, scope: 'company' } });
    expect(allowed.data).toEqual(first.data);

    const retry = await plantAdminA.send(createGroup, { input: { ...input, scope: 'plant' } });
    expect(retry.errors?.[0]?.extensions).toMatchObject({ code: 'NOT_FOUND' });
  });

  /** Creates group `code` at `scope` as `client`, with `color` when one is given. */
  async function create(
    client: GqlClient,
    code: string,
    { scope = 'plant', color }: { scope?: 'company' | 'plant'; color?: string } = {},
  ): Promise<Group | undefined> {
    const answer = await client.send(createGroup, {
      input: { id: randomUUIDv7(), code, name: `Group ${code}`, scope, color },
    });
    expect(answer.errors).toBeUndefined();
    return answer.data?.coreCreateEquipmentGroup as Group | undefined;
  }

  it('#729 a group created without a color takes the first palette color that no group the plant sees uses', async () => {
    const place = await givenPlace();
    await create(place.companyAdmin, 'ASM', { scope: 'company', color: 'palette-1' });
    await create(place.plantAdminA, 'TRN', { color: 'palette-3' });
    await create(place.plantAdminB, 'MIL', { color: 'palette-2' });

    const group = await create(place.plantAdminA, 'WLD');

    expect(group).toMatchObject({ color: 'palette-2', colorFrom: 'palette' });
  });

  it("#729 a Company admin's plant group without a color skips no color that only another plant uses", async () => {
    const place = await givenPlace();
    await create(place.plantAdminB, 'MIL', { color: 'palette-1' });

    const group = await create(place.companyAdmin, 'WLD');

    expect(group).toMatchObject({ color: 'palette-1', colorFrom: 'palette' });
  });

  it('#729 an archived group leaves its color free for the next group without one', async () => {
    const place = await givenPlace();
    await create(place.plantAdminA, 'ASM', { color: 'palette-1' });
    const old = await create(place.plantAdminA, 'OLD', { color: 'palette-2' });
    await place.plantAdminA.send(
      `mutation ($input: CoreArchiveEquipmentGroupInput!) {
        coreArchiveEquipmentGroup(input: $input) { id }
      }`,
      { input: { id: old?.id, expectedVersion: 1 } },
    );

    const group = await create(place.plantAdminA, 'WLD');

    expect(group).toMatchObject({ color: 'palette-2', colorFrom: 'palette' });
  });

  it('#729 a color given at create is set, and a new color at update is set too', async () => {
    const place = await givenPlace();
    const group = await create(place.plantAdminA, 'ASM', { color: 'palette-7' });

    const changed = await place.plantAdminA.send(updateGroup, {
      input: {
        id: group?.id,
        expectedVersion: 1,
        code: 'ASM',
        name: 'Assembly',
        color: 'palette-9',
      },
    });

    expect(group).toMatchObject({ color: 'palette-7', colorFrom: 'set' });
    expect(changed.data?.coreUpdateEquipmentGroup).toMatchObject({
      color: 'palette-9',
      colorFrom: 'set',
      version: 2,
    });
  });

  it('#729 an update without a color, or with the color the group has, keeps the color and where it came from', async () => {
    const place = await givenPlace();
    const group = await create(place.plantAdminA, 'ASM');
    const input = { id: group?.id, code: 'ASM', name: 'Assembly' };

    const without = await place.plantAdminA.send(updateGroup, {
      input: { ...input, expectedVersion: 1 },
    });
    const same = await place.plantAdminA.send(updateGroup, {
      input: { ...input, expectedVersion: 2, color: group?.color },
    });

    expect(group).toMatchObject({ color: 'palette-1', colorFrom: 'palette' });
    expect(without.data?.coreUpdateEquipmentGroup).toMatchObject({
      color: 'palette-1',
      colorFrom: 'palette',
    });
    expect(same.data?.coreUpdateEquipmentGroup).toMatchObject({
      color: 'palette-1',
      colorFrom: 'palette',
      version: 3,
    });
  });

  it('#729 a color outside the palette is refused on color', async () => {
    const place = await givenPlace();

    const answer = await place.plantAdminA.send(createGroup, {
      input: { id: randomUUIDv7(), code: 'ASM', name: 'Assembly', scope: 'plant', color: 'red' },
    });

    expect(answer.errors?.[0]?.extensions).toMatchObject({
      code: 'BAD_USER_INPUT',
      fieldErrors: [{ path: ['color'] }],
    });
  });
});
