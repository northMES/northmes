// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFileSync } from 'node:fs';
import {
  givenCompany,
  givenPublicApiToken,
  givenUser,
  hostFactoryWithPublicApi,
  signIn,
} from '@northmes/backend/testing';
import { PROBLEM_TYPE_BASE } from '@northmes/sdk/rest';
import { createTestApp, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { currentCorrelationId } from '../../src/correlation.ts';
import { PublicApiCredentials } from '../../src/http/public-api/public-api-credentials.ts';

const backendVersion = (
  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

describe('GET /api/v1/openapi.json', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;
  let url = '';

  beforeAll(async () => {
    testApp = await createTestApp({
      modules: ['core'],
      hostFactory: hostFactoryWithPublicApi,
      database: db,
    });
    await testApp.app.listen(0, '127.0.0.1');
    url = await testApp.app.getUrl();
  });

  afterAll(async () => {
    await testApp?.app.close();
  });

  async function get(headers: Record<string, string> = {}) {
    const response = await fetch(`${url}/api/v1/openapi.json`, { headers });
    return {
      correlationId: response.headers.get('x-northmes-correlation-id'),
      status: response.status,
      contentType: response.headers.get('content-type') ?? '',
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  it('ADR0046 public REST and OpenAPI refusals carry the id seen during credential resolution', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const seen: (string | undefined)[] = [];
    const credentials = testApp.app.get(PublicApiCredentials);
    const resolve = vi.spyOn(credentials, 'resolve').mockImplementation(async () => {
      seen.push(currentCorrelationId());
      return null;
    });
    const caller = '01900000-0000-7000-8000-000000000001';
    try {
      for (const path of ['core/articles', 'openapi.json']) {
        const response = await fetch(`${url}/api/v1/${path}`, {
          headers: { 'x-northmes-correlation-id': caller, authorization: 'Bearer invalid' },
        });
        const id = response.headers.get('x-northmes-correlation-id');
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(id).not.toBe(caller);
        expect(await response.json()).toMatchObject({
          code: 'core.unauthenticated',
          correlationId: id,
        });
        expect(seen.at(-1)).toBe(id);
      }
      expect(new Set(seen).size).toBe(2);
    } finally {
      resolve.mockRestore();
    }
  });

  it('ADR0073-W4 an anonymous request gets 401 core.unauthenticated as a problem', async () => {
    const { status, contentType, body } = await get();

    expect(status).toBe(401);
    expect(contentType).toMatch(/^application\/problem\+json/);
    expect(body).toMatchObject({
      type: `${PROBLEM_TYPE_BASE}core.unauthenticated`,
      status: 401,
      code: 'core.unauthenticated',
      instance: '/api/v1/openapi.json',
    });
  });

  it('ADR0073-W4 a bearer token that is no credential gets 401', async () => {
    const { status } = await get({ authorization: 'Bearer nms_int_not-a-token' });

    expect(status).toBe(401);
  });

  it("ADR0073-W4 a credential of the public API gets the installation's document, with info.version the image version", async () => {
    const { company } = await givenCompany(db.ownerUrl, {});
    const userId = await givenUser(db.ownerUrl, [{ scopeId: company, permissions: [] }]);

    const { status, contentType, body, correlationId } = await get({
      authorization: givenPublicApiToken({ userId, companyId: company }),
    });

    expect(status).toBe(200);
    expect(correlationId).toBeTruthy();
    expect(contentType).toMatch(/^application\/json/);
    expect(body).toMatchObject({ openapi: '3.1.0', info: { version: backendVersion } });
    expect(Object.keys(body.paths as object)).toEqual(
      expect.arrayContaining(['/api/v1/core/articles', '/api/v1/core/article-groups/{id}']),
    );
  });

  it("ADR0073-W4 the web's JWT gets the same document", async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { company } = await givenCompany(db.ownerUrl, {});
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: company, permissions: [] },
    ]);
    const userId = await givenUser(db.ownerUrl, [{ scopeId: company, permissions: [] }]);
    const token = givenPublicApiToken({ userId, companyId: company });

    const web = await get({ authorization });

    expect(web.status).toBe(200);
    expect(web.body).toEqual((await get({ authorization: token })).body);
  });
});
