// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boot } from '../../src/boot/boot.ts';
import { GRAPHQL_PATH } from '../../src/graphql/server.ts';
import { alpha } from '../fixtures/graphql/alpha.ts';
import { serverEnvKeys, useServerEnv } from '../fixtures/server-env.ts';

// The body cap of #477 through the server's own HTTP stack, where Express parses JSON before Yoga
// and Yoga reads every other content type itself.

const env = {
  ...useServerEnv(),
  NORTHMES_CONFIG: fileURLToPath(new URL('../fixtures/graphql/web-origins.json', import.meta.url)),
};

let app: INestApplication | undefined;

beforeEach(() => {
  for (const key of serverEnvKeys) vi.stubEnv(key, undefined);
  vi.stubEnv('NORTHMES_CONFIG', undefined);
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

describe('the request limits on the HTTP server (B4)', () => {
  const query = '{ alphaThing(id: "t-1") { id } }';
  const json = JSON.stringify({ query });

  let url: string;

  function post(contentType: string, body: string) {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    });
  }

  beforeEach(async () => {
    const log = { info: vi.fn<(line: string) => void>(), error: vi.fn<(line: string) => void>() };
    app = await boot({ env, modules: [alpha], exit: vi.fn(), log });
    if (!app) throw new Error(`boot exited: ${log.error.mock.calls.join('\n')}`);
    url = `${await app.getUrl()}${GRAPHQL_PATH}`;
  });

  function withoutLength() {
    return new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{'));
        controller.close();
      },
    });
  }

  function malformed(body: string | ReadableStream, origin?: string) {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(origin && { origin }) },
      body,
      duplex: 'half',
    } as RequestInit);
  }

  it('E02-S04 a configured web origin can read the GraphQL correlation id', async () => {
    const origin = 'https://web.example.com';
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: json,
    });
    expect(await response.json()).toEqual({ data: { alphaThing: { id: 't-1' } } });
    expectReadable(response, origin);
  });

  it('B4 refuses malformed JSON without Content-Length before parsing', async () => {
    expect((await malformed(withoutLength())).status).toBe(411);
  });

  for (const [path, origin, errorCode] of [
    ['/graphql', 'https://other.example.com', 'core.origin_forbidden'],
    ['/api/v1/openapi.json', 'https://other.example.com', 'core.origin_forbidden'],
    ['/api/account/password', 'https://other.example.com', 'core.origin_forbidden'],
    ['/api/account/password', undefined, 'core.origin_required'],
  ] as const) {
    it(`E05-S05 refuses malformed JSON on ${path} with ${errorCode}`, async () => {
      const response = await fetch(new URL(path, url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(origin && { origin }) },
        body: '{"input":invalid-marker}',
      });
      expect(response.status).toBe(403);
      expect(response.headers.has('access-control-allow-origin')).toBe(false);
      const correlationId = response.headers.get('x-northmes-correlation-id');
      expect(correlationId).toBeTruthy();
      const refusal = await response.json();
      expect(refusal).toMatchObject({ errorCode, correlationId });
      expect(JSON.stringify(refusal)).not.toContain('invalid-marker');
    });
  }

  function expectReadable(response: Response, origin: string) {
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    expect(response.headers.has('access-control-allow-credentials')).toBe(false);
    expect(response.headers.get('access-control-expose-headers')?.split(/,\s*/)).toContain(
      'x-northmes-correlation-id',
    );
    expect(response.headers.get('x-northmes-correlation-id')).toBeTruthy();
  }

  it('B4 lets the web origin read the same masked JSON error code in GraphQL and REST', async () => {
    const origin = 'https://web.example.com';
    const body = '{"input":invalid-marker}';
    const graphql = await malformed(body, origin);
    expect(graphql.status).toBe(400);
    expectReadable(graphql, origin);
    const id = graphql.headers.get('x-northmes-correlation-id');
    expect(await graphql.json()).toEqual({
      errors: [
        {
          message: 'Send a valid request.',
          extensions: {
            code: 'BAD_USER_INPUT',
            errorCode: 'core.request.malformed',
            correlationId: id,
          },
        },
      ],
    });
    const rest = await fetch(new URL('/api/v1/openapi.json', url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body,
    });
    expect(rest.status).toBe(400);
    expectReadable(rest, origin);
    expect(rest.headers.get('content-type')).toContain('application/problem+json');
    const problem = await rest.json();
    expect(problem).toMatchObject({
      status: 400,
      code: 'core.request.malformed',
      detail: 'Send a valid request.',
      correlationId: rest.headers.get('x-northmes-correlation-id'),
    });
    expect(JSON.stringify(problem)).not.toContain('invalid-marker');
  });

  it('B4 keeps the REST instance path case and trailing slash without the query', async () => {
    const response = await fetch(new URL('/api/v1/core/articles/PartA/?q=private', url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ instance: '/api/v1/core/articles/PartA/' });
  });

  it('B4 lets the web origin read the 413 for a large account request', async () => {
    const origin = 'https://web.example.com';
    const response = await fetch(new URL('/api/account/password', url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: 'x'.repeat(150_000),
    });
    expect(response.status).toBe(413);
    expectReadable(response, origin);
    expect(await response.json()).toMatchObject({
      statusCode: 413,
      errorCode: 'core.request.too_large',
      correlationId: response.headers.get('x-northmes-correlation-id'),
    });
  });

  for (const [status, body, message] of [
    [411, withoutLength, 'The request body needs a Content-Length.'],
    [413, () => '{'.padEnd(100_001), 'The request body is over the limit of 100000 bytes.'],
  ] as const) {
    it(`B4 lets a configured web origin read the ${status} refusal without credentials`, async () => {
      const origin = 'https://web.example.com';
      const response = await malformed(body(), origin);
      expect(response.status).toBe(status);
      expect(response.headers.get('access-control-allow-origin')).toBe(origin);
      expect(response.headers.get('access-control-allow-credentials')).toBeNull();
      expect(response.headers.get('x-northmes-correlation-id')).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(await response.json()).toEqual({
        errors: [
          {
            message,
            extensions: {
              code: 'BAD_USER_INPUT',
              errorCode: status === 411 ? 'core.length_required' : 'core.request.too_large',
              correlationId: response.headers.get('x-northmes-correlation-id'),
            },
          },
        ],
      });
    });

    it(`B4 refuses an unlisted origin before returning ${status}`, async () => {
      const response = await malformed(body(), 'https://other.example.com');
      expect(response.status).toBe(403);
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
      const id = response.headers.get('x-northmes-correlation-id');
      expect(id).toBeTruthy();
      expect(await response.json()).toMatchObject({
        errorCode: 'core.origin_forbidden',
        correlationId: id,
      });
    });
  }

  // Plan 05 specifies 100 kB. The query, JSON envelope and padding are all ASCII.
  for (const [contentType, body] of [
    ['application/json', json],
    ['application/graphql+json', json],
    ['application/graphql', query],
  ] as const) {
    it(`B4 executes a 100000-byte ${contentType} query`, async () => {
      const response = await post(contentType, body.padEnd(100_000));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { alphaThing: { id: 't-1' } } });
    });

    it(`B4 refuses a 100001-byte ${contentType} request`, async () => {
      const response = await post(contentType, body.padEnd(100_001));
      expect(response.status).toBe(413);
    });

    it(`B4 refuses 100001 bytes of malformed ${contentType} before parsing`, async () => {
      const response = await post(contentType, '{'.padEnd(100_001));
      expect(response.status).toBe(413);
    });
  }
});
