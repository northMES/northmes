// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenCompany, hostFactory, queryAsCore, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('E06-S13 GET /api/v1/web/modules', () => {
  const db = useTestDatabase();
  let host: TestApp;
  let url: string;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
    url = await host.app.getUrl();
  });
  afterAll(async () => {
    await host.app.close();
  });

  function boot(slug: string, authorization?: string, header?: string) {
    return fetch(`${url}/api/v1/web/modules?plant=${slug}`, {
      headers: {
        ...(authorization && { authorization }),
        ...(header && { 'x-northmes-plant': header }),
      },
    });
  }

  it('requires a session and refuses inaccessible, unknown and conflicting plants', async () => {
    const {
      company,
      plants: [plant],
      slugs: [a, b],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!plant || !a || !b) throw new Error('Missing plants');
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.article:read'] },
    ]);
    const anonymous = await boot(a);
    expect(anonymous.status).toBe(401);
    const correlationId = anonymous.headers.get('x-northmes-correlation-id');
    expect(correlationId).toBeTruthy();
    expect(await anonymous.json()).toMatchObject({
      statusCode: 401,
      errorCode: 'core.unauthenticated',
      correlationId,
    });
    expect((await boot(b, authorization)).status).toBe(403);
    expect((await boot('unknown', authorization)).status).toBe(403);
    const both = await signIn(host.app, db.ownerUrl, [
      { scopeId: company, permissions: ['core.article:read'] },
    ]);
    expect((await boot(b, both.authorization, a)).status).toBe(403);
    const invalid = await boot('', authorization);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      statusCode: 400,
      errorCode: 'core.invalid_plant_slug',
      fieldErrors: [{ path: ['plant'], code: 'core.invalid_plant_slug' }],
    });
  });

  it('resolves the company and plant together before loading display settings', async () => {
    const east = await givenCompany(db.ownerUrl, { name: 'East Foundry', plants: 1 });
    const west = await givenCompany(db.ownerUrl, { name: 'West Foundry', plants: 1 });
    const [a] = east.plants;
    const [b] = west.plants;
    if (!a || !b) throw new Error('Missing plants');
    await queryAsCore(db.ownerUrl, 'update core.plant set slug = $1 where id in ($2, $3)', [
      'works',
      a,
      b,
    ]);
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      { scopeId: a, permissions: ['core.article:read'] },
      { scopeId: b, permissions: ['core.article:read'] },
    ]);
    expect((await boot('works', authorization)).status).toBe(403);
    expect((await boot('other/works', authorization)).status).toBe(403);
    expect((await boot('west-foundry/works', authorization, 'east-foundry/works')).status).toBe(
      403,
    );
    for (const [path, id] of [
      ['east-foundry/works', a],
      ['west-foundry/works', b],
    ] as const) {
      expect(await (await boot(path, authorization)).json()).toMatchObject({
        plant: { id, slug: 'works' },
      });
    }
  });

  it('returns only the selected plant clock and effective formats to a session without management rights', async () => {
    const {
      company,
      plants: [first, second],
      slugs: [a, b],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!first || !second || !a || !b) throw new Error('Missing plants');
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [second], reason: 'Set plant clock' },
      (tx) =>
        tx.query(
          "update core.plant set time_zone = 'Europe/Stockholm', production_day_start = '06:00' where id = $1",
          [second],
        ),
    );
    const admin = await signIn(host.app, db.ownerUrl, [
      { scopeId: company, permissions: ['core.settings:manage'] },
    ]);
    const client = gqlClient(url, {
      headers: { authorization: admin.authorization, 'x-northmes-plant': b },
    });
    for (const [company, changes] of [
      [true, { dateFormat: 'dmyDot', hourCycle: 'h12' }],
      [false, { dateFormat: 'iso', numberFormat: 'commaPoint' }],
    ] as const) {
      const saved = await client.send(
        'mutation ($input: CoreSavePresentationSettingsInput!) { coreSavePresentationSettings(input:$input) { plantVersion } }',
        {
          input: {
            company,
            version: 0,
            changes: JSON.stringify(changes),
            reason: 'Match local forms',
          },
        },
      );
      expect(saved.errors).toBeUndefined();
    }
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      { scopeId: company, permissions: ['core.article:read'] },
    ]);
    const response = await boot(b, authorization);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      plant: {
        id: second,
        slug: b,
        name: 'Plant 2',
        timeZone: 'Europe/Stockholm',
        presentation: { dateFormat: 'iso', hourCycle: 'h12', numberFormat: 'commaPoint' },
      },
    });
    expect(await (await boot(a, authorization, a)).json()).toEqual({
      plant: {
        id: first,
        slug: a,
        name: 'Plant 1',
        timeZone: null,
        presentation: { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'spaceComma' },
      },
    });
  });
});
