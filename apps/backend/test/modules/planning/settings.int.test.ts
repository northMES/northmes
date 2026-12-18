// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const fields = 'companyVersion plantVersion rules { key value source }';
const query = `{ planningSettings { ${fields} } }`;
const mutation = `mutation ($input: PlanningSaveSettingsInput!) {
  planningSaveSettings(input: $input) { ${fields} }
}`;

describe('E07-S08 planning settings', () => {
  const db = useTestDatabase();
  let host: TestApp;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await host.app.close();
  });

  async function at(scopeId: string, slug: string, permission = 'planning.settings:manage') {
    const { authorization, userId } = await signIn(host.app, db.ownerUrl, [
      { scopeId, permissions: [permission] },
    ]);
    const client = gqlClient(await host.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    return {
      userId,
      read: () => client.send(query),
      save: (changes: object, company = false, version = 0) =>
        client.send(mutation, {
          input: {
            changes: JSON.stringify(changes),
            company,
            version,
            reason: 'Pilot shift change',
          },
        }),
    };
  }

  it('refuses a reader at the plant and a plant manager at the company', async () => {
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { name: 'Pilot', plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const reader = await at(plant, slug, 'planning.productionOrder:read');
    const manager = await at(plant, slug);
    for (const result of [
      await reader.read(),
      await reader.save({ frozenHours: 4 }),
      await manager.save({ frozenHours: 4 }, true),
    ]) {
      expect(result.errors?.[0]?.extensions).toMatchObject({
        code: 'FORBIDDEN',
        errorCode: 'core.forbidden',
      });
    }
    expect(await manager.read()).toMatchObject({
      data: { planningSettings: { companyVersion: 0, plantVersion: 0 } },
    });
  });

  it('refuses invalid patches and accepts only one concurrent first save', async () => {
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(plant, slug);
    for (const patch of [
      { unknown: null },
      { frozenHours: -2 },
      { planningFactorSource: 'factor' },
    ]) {
      expect((await manager.save(patch)).errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
      });
    }
    const results = await Promise.all([
      manager.save({ frozenHours: 1 }),
      manager.save({ frozenHours: 2 }),
    ]);
    expect(results.filter((result) => result.data)).toHaveLength(1);
    expect(results.find((result) => result.errors)?.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('E06-S08 counts role and assignment changes in the configuration revision', async () => {
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const revision = () =>
      db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'Check revision' },
        async (tx) =>
          Number((await tx.query('select revision from core.config_revision')).rows[0].revision),
      );
    const before = await revision();
    await at(plant, slug);
    expect(await revision()).toBe(before + 2);
  });

  it('persists sparse changes, inherits per field and clears a plant override without changing a sibling', async () => {
    const {
      company,
      plants: [plant],
      slugs: [a, b],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!plant || !a || !b) throw new Error('Missing plants');
    const manager = await at(company, a);
    const sibling = await at(company, b);
    expect(await manager.save({ deadlineRule: 'endOfShift', frozenHours: 8 }, true)).toMatchObject({
      data: { planningSaveSettings: { companyVersion: 1 } },
    });
    expect(await manager.save({ frozenHours: 0, retoolOverlapsLeadTime: false })).toMatchObject({
      data: { planningSaveSettings: { plantVersion: 1 } },
    });
    const rule = (key: string, value: string, source: string) => ({ key, value, source });
    expect(await manager.read()).toMatchObject({
      data: {
        planningSettings: {
          rules: expect.arrayContaining([
            rule('deadlineRule', 'endOfShift', 'company'),
            rule('frozenHours', '0', 'plant'),
            rule('leadTimeBasis', 'elapsed', 'default'),
          ]),
        },
      },
    });
    expect(await sibling.read()).toMatchObject({
      data: {
        planningSettings: { rules: expect.arrayContaining([rule('frozenHours', '8', 'company')]) },
      },
    });
    expect((await manager.save({ frozenHours: 4 })).errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
    });
    expect(await manager.save({ frozenHours: null }, false, 1)).toMatchObject({
      data: {
        planningSaveSettings: {
          rules: expect.arrayContaining([
            rule('frozenHours', '8', 'company'),
            rule('retoolOverlapsLeadTime', 'false', 'plant'),
          ]),
        },
      },
    });
    const history = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'Check history' },
      (tx) =>
        tx.query(
          'select actor_id, reason, version, revision from core.settings_change order by version',
        ),
    );
    expect(history.rows).toMatchObject([
      { actor_id: manager.userId, reason: 'Pilot shift change', version: 1 },
      { version: 2 },
    ]);
    expect(Number(history.rows[1]?.revision)).toBe(Number(history.rows[0]?.revision) + 1);
  });
});
