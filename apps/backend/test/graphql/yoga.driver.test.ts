// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { buildSchema } from 'graphql';
import { expect, it } from 'vitest';
import { YogaDriver } from '../../src/graphql/yoga.driver.ts';

it('B4 closes a malformed upgrade target like an unknown path', async () => {
  const server = new EventEmitter();
  const driver = new YogaDriver();
  Object.assign(driver, { httpAdapterHost: { httpAdapter: { getHttpServer: () => server } } });
  await driver.start({ schema: buildSchema('type Query { ok: Boolean }') });
  try {
    for (const url of ['/other', 'http://[']) {
      const socket = new PassThrough();
      let response = '';
      socket.on('data', (chunk) => {
        response += chunk;
      });
      server.emit('upgrade', { url }, socket, Buffer.alloc(0));
      expect(response).toBe('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      expect(socket.writableEnded).toBe(true);
    }
  } finally {
    await driver.stop();
  }
});
