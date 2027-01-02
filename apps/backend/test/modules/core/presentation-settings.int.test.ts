// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenArticle, givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const fields = 'companyVersion plantVersion rules { key value source companyValue }';
const query = `query ($companyId: ID) { corePresentationSettings(companyId: $companyId) { ${fields} } }`;
const mutation = `mutation ($input: CoreSavePresentationSettingsInput!) {
  coreSavePresentationSettings(input: $input) { ${fields} }
}`;

describe('E06-S13 presentation settings', () => {
  const db = useTestDatabase();
  let host: TestApp;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await host.app.close();
  });

  async function at(scopeId: string, slug?: string, permission = 'core.settings:manage') {
    const { authorization, userId } = await signIn(host.app, db.ownerUrl, [
      { scopeId, permissions: [permission] },
    ]);
    const url = await host.app.getUrl();
    const client = gqlClient(url, {
      headers: { authorization, ...(slug && { 'x-northmes-plant': slug }) },
    });
    return {
      userId,
      read: (companyId?: string) => client.send(query, { companyId }),
      save: (changes: object, version = 0, company = false, companyId?: string) =>
        client.send(mutation, {
          input: {
            changes: JSON.stringify(changes),
            company,
            companyId,
            version,
            reason: 'Match shift sheets',
          },
        }),
    };
  }

  it('keeps GraphQL timestamps unchanged when the company changes all three formats', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const id = await givenArticle(db.ownerUrl, {
      plants: [plant],
      code: 'BR-410',
      name: 'Bracket',
    });
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.article:read'] },
    ]);
    const client = gqlClient(await host.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const read = () =>
      client.send('query ($id: ID!) { coreArticle(id:$id) { updatedAt } }', { id });
    const before = await read();
    expect(before.data).toMatchObject({
      coreArticle: { updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) },
    });
    const admin = await at(company, slug);
    expect(
      (
        await admin.save(
          { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'commaPoint' },
          0,
          true,
        )
      ).errors,
    ).toBeUndefined();
    expect(await read()).toEqual(before);
  });

  it('refuses management reads and writes without the permission at the target scope', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const other = await givenCompany(db.ownerUrl);
    const reader = await at(plant, slug, 'core.article:read');
    const manager = await at(plant, slug);
    const admin = await at(company);
    const patch = { hourCycle: 'h12' };
    for (const result of [
      await reader.read(),
      await reader.save(patch),
      await manager.save(patch, 0, true),
      await admin.read(other.company),
      await admin.read(plant),
      await admin.save(patch, 0, true, plant),
      await admin.save(patch, 0, true, other.company),
      await admin.save(patch, 0, false, company),
    ])
      expect(result.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
    expect((await manager.read()).data).toMatchObject({
      corePresentationSettings: { companyVersion: 0, plantVersion: 0 },
    });
  });

  it('refuses timeZone even alongside a valid change, unknown keys and unsupported formats', async () => {
    const {
      company,
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    const admin = await at(company, slug);
    for (const changes of [
      { timeZone: 'UTC', hourCycle: 'h12' },
      { timeZone: null },
      { locale: 'sv' },
      { dateFormat: 'yyyy' },
      { hourCycle: 'h24' },
      { numberFormat: 'local' },
    ]) {
      expect((await admin.save(changes)).errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
        errorCode:
          'timeZone' in changes || 'locale' in changes
            ? 'core.invalid_presentation_changes'
            : 'core.invalid_presentation_format',
        fieldErrors: [{ path: ['changes'] }],
      });
    }
    expect((await admin.read()).data).toMatchObject({
      corePresentationSettings: { plantVersion: 0 },
    });
  });

  it('resolves each field independently and restores company inheritance on clear', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const admin = await at(company);
    const manager = await at(plant, slug);
    expect(
      (await admin.save({ dateFormat: 'dmyDot', hourCycle: 'h12' }, 0, true, company)).data,
    ).toMatchObject({ coreSavePresentationSettings: { companyVersion: 1 } });
    expect((await manager.save({ dateFormat: 'iso' })).errors).toBeUndefined();
    expect((await manager.read()).data).toEqual({
      corePresentationSettings: {
        companyVersion: 1,
        plantVersion: 1,
        rules: [
          { key: 'dateFormat', value: 'iso', source: 'plant', companyValue: 'dmyDot' },
          { key: 'hourCycle', value: 'h12', source: 'company', companyValue: 'h12' },
          { key: 'numberFormat', value: 'spaceComma', source: 'default', companyValue: null },
        ],
      },
    });
    expect((await admin.read(company)).data).toMatchObject({
      corePresentationSettings: { companyVersion: 1, plantVersion: 0 },
    });
    expect((await manager.save({ dateFormat: null }, 1)).data).toMatchObject({
      coreSavePresentationSettings: {
        plantVersion: 2,
        rules: expect.arrayContaining([
          { key: 'dateFormat', value: 'dmyDot', source: 'company', companyValue: 'dmyDot' },
        ]),
      },
    });
  });

  it('preserves newer format fields on edit without exposing them as settings', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(plant, slug);
    const context = {
      principal: { type: 'system' as const, id: 'fixture' },
      scopes: [plant, company],
      reason: 'Format compatibility',
    };
    await db.command(context, (tx) =>
      tx.query(
        `insert into core.settings_change(scope_id,module_id,version,actor_id,reason,overrides)
         values ($1,'core.presentation',1,$2,'Newer version','{"futureField":"wide"}')`,
        [plant, manager.userId],
      ),
    );
    expect((await manager.save({ hourCycle: 'h12' }, 1)).data).toMatchObject({
      coreSavePresentationSettings: {
        plantVersion: 2,
        rules: [{ key: 'dateFormat' }, { key: 'hourCycle', value: 'h12' }, { key: 'numberFormat' }],
      },
    });
    const { rows } = await db.command(context, (tx) =>
      tx.query(
        `select overrides from core.settings_change where scope_id=$1 and module_id='core.presentation' and version=2`,
        [plant],
      ),
    );
    expect(rows).toEqual([{ overrides: { futureField: 'wide', hourCycle: 'h12' } }]);
  });

  it('records one revision per change and none for stale or unchanged edits', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const admin = await at(company, slug);
    const fixture = {
      principal: { type: 'system' as const, id: 'fixture' },
      scopes: [plant, company],
      reason: 'Check format history',
    };
    const revision = async () =>
      Number(
        (await db.command(fixture, (tx) => tx.query('select revision from core.config_revision')))
          .rows[0]?.revision,
      );
    const before = await revision();
    expect((await admin.save({ hourCycle: 'h12' }, 0, true)).errors).toBeUndefined();
    expect((await admin.save({ numberFormat: 'pointComma' })).errors).toBeUndefined();
    expect((await admin.save({ numberFormat: 'pointComma' }, 1)).errors).toBeUndefined();
    for (const company of [true, false])
      expect(
        (await admin.save({ dateFormat: 'mdySlash' }, 0, company)).errors?.[0]?.extensions,
      ).toMatchObject({ errorCode: 'core.version_conflict' });
    const history = await db.command(fixture, (tx) =>
      tx.query(
        'select scope_id, actor_id, reason, version, overrides, revision from core.settings_change where module_id = $1 order by revision',
        ['core.presentation'],
      ),
    );
    expect(history.rows).toEqual([
      {
        scope_id: company,
        actor_id: admin.userId,
        reason: 'Match shift sheets',
        version: 1,
        overrides: { hourCycle: 'h12' },
        revision: String(before + 1),
      },
      {
        scope_id: plant,
        actor_id: admin.userId,
        reason: 'Match shift sheets',
        version: 1,
        overrides: { numberFormat: 'pointComma' },
        revision: String(before + 2),
      },
    ]);
    expect(await revision()).toBe(before + 2);
  });
});
