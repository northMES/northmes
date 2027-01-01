// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const query = `query ($companyId: ID!) {
  coreDataLanguageSettings(companyId: $companyId) { dataLanguage version }
}`;
const mutation = `mutation ($input: CoreSaveDataLanguageInput!) {
  coreSaveDataLanguage(input: $input) { dataLanguage version }
}`;

describe('#89 company data language', () => {
  const db = useTestDatabase();
  let host: TestApp;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await host.app.close();
  });

  async function at(scope: string | string[], slug?: string, permission = 'core.settings:manage') {
    const scopes = typeof scope === 'string' ? [scope] : scope;
    const { authorization, userId } = await signIn(
      host.app,
      db.ownerUrl,
      scopes.map((scopeId) => ({ scopeId, permissions: [permission] })),
    );
    const client = gqlClient(await host.app.getUrl(), {
      headers: { authorization, ...(slug && { 'x-northmes-plant': slug }) },
    });
    return {
      userId,
      companies: () => client.send('{ coreCompanies { id dataLanguage } }'),
      read: (companyId: string) => client.send(query, { companyId }),
      save: (
        companyId: string,
        dataLanguage: string | null | undefined,
        version = 0,
        reason = 'Match labels',
      ) => client.send(mutation, { input: { companyId, dataLanguage, version, reason } }),
    };
  }

  it('requires management permission at the named company, even with a plant header', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const other = await givenCompany(db.ownerUrl);
    const manager = await at(plant, slug);
    const plantOnly = await at(plant);
    const admin = await at(company);
    const both = await at([company, other.company], slug);
    const member = await at(company, undefined, 'core.article:read');
    for (const [client, id] of [
      [manager, company],
      [plantOnly, plant],
      [admin, plant],
      [admin, other.company],
      [both, other.company],
      [member, company],
    ] as const) {
      for (const result of [await client.read(id), await client.save(id, 'sv')]) {
        expect(result.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
      }
    }
    expect(await admin.read(company)).toMatchObject({
      data: { coreDataLanguageSettings: { dataLanguage: null, version: 0 } },
    });
  });

  it('shows members the language of their company with and without a plant header', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const admin = await at(company);
    const member = await at(plant, undefined, 'core.article:read');
    const operator = await at(plant, slug, 'core.article:read');
    expect((await admin.save(company, 'sv')).errors).toBeUndefined();
    for (const client of [member, operator]) {
      expect((await client.companies()).data).toEqual({
        coreCompanies: [{ id: company, dataLanguage: 'sv' }],
      });
    }
    expect((await admin.save(company, null, 1)).errors).toBeUndefined();
    expect((await member.companies()).data).toEqual({
      coreCompanies: [{ id: company, dataLanguage: null }],
    });
  });

  it('records canonical changes and clears, rejecting malformed or stale edits', async () => {
    const {
      company,
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    const admin = await at(company, slug);
    expect((await admin.read('invalid')).errors?.[0]?.extensions).toMatchObject({
      code: 'BAD_USER_INPUT',
      errorCode: 'core.invalid_company_id',
      fieldErrors: [{ path: ['companyId'], code: 'core.invalid_company_id' }],
    });
    for (const result of [
      await admin.save(company, 'en_US'),
      await admin.save(company, 'sv', 0, '  '),
    ]) {
      expect(result.errors?.[0]?.extensions).toMatchObject({ code: 'BAD_USER_INPUT' });
    }
    expect((await admin.save(company, 'EN-gb')).data).toEqual({
      coreSaveDataLanguage: { dataLanguage: 'en-GB', version: 1 },
    });
    expect((await admin.save(company, 'en-GB', 1)).data).toEqual({
      coreSaveDataLanguage: { dataLanguage: 'en-GB', version: 1 },
    });
    expect((await admin.save(company, 'sv')).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.version_conflict',
    });
    expect((await admin.read(company)).data).toEqual({
      coreDataLanguageSettings: { dataLanguage: 'en-GB', version: 1 },
    });
    expect((await admin.save(company, undefined, 1, 'Mixed languages')).data).toEqual({
      coreSaveDataLanguage: { dataLanguage: null, version: 2 },
    });
    const history = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [company], reason: 'Check history' },
      (tx) =>
        tx.query(
          'select actor_id, reason, version, overrides from core.settings_change order by version',
        ),
    );
    expect(history.rows).toEqual([
      {
        actor_id: admin.userId,
        reason: 'Match labels',
        version: 1,
        overrides: { dataLanguage: 'en-GB' },
      },
      { actor_id: admin.userId, reason: 'Mixed languages', version: 2, overrides: {} },
    ]);
  });
});
