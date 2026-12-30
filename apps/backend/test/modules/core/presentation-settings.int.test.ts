// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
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
  afterAll(async () => { await host.app.close(); });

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
      read: (companyId?: string) => client.send(query, {companyId}),
      save: (changes: object, version = 0, company = false, companyId?: string) =>
        client.send(mutation, {
          input: { changes: JSON.stringify(changes), company, companyId, version, reason: 'Match shift sheets' },
        }),
    };
  }

  it('refuses management reads and writes without the permission at the target scope', async () => {
    const {company, plants:[plant], slugs:[slug]} = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const other = await givenCompany(db.ownerUrl);
    const reader = await at(plant, slug, 'core.article:read');
    const manager = await at(plant, slug);
    const admin = await at(company);
    const patch = {hourCycle:'h12'};
    for (const result of [
      await reader.read(), await reader.save(patch), await manager.save(patch,0,true),
      await admin.read(other.company), await admin.save(patch,0,true,other.company),
      await admin.save(patch,0,false,company),
    ]) expect(result.errors?.[0]?.extensions).toMatchObject({errorCode:'core.forbidden'});
    expect((await manager.read()).data).toMatchObject({corePresentationSettings:{companyVersion:0,plantVersion:0}});
  });
});
