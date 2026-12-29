// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boot } from '../../src/boot/boot.ts';
import { GRAPHQL_PATH } from '../../src/graphql/server.ts';
import { alpha } from '../fixtures/graphql/alpha.ts';
import { serverEnvKeys, useServerEnv } from '../fixtures/server-env.ts';

// The body cap of #477 through the server's own HTTP stack, where Express parses JSON before Yoga
// and Yoga reads every other content type itself.

const env = useServerEnv();

let app: INestApplication | undefined;

beforeEach(() => {
  for (const key of serverEnvKeys) vi.stubEnv(key, undefined);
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

  it('B4 refuses malformed JSON without Content-Length before parsing', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{'));
        controller.close();
      },
    });
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(411);
  });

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
