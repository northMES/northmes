// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { hostFactory } from '@northmes/backend/testing';
import { createTestApp, given, useTestDatabase, withClient } from '@northmes/testing';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { publishBatch } from '../../src/events/event-sequencer.ts';

const db = useTestDatabase();

it('E05-S09 without consumers only the committed nonempty batch notifies once with its highest position', async () => {
  const plant = given.plant();
  const principal = { type: 'system', id: 'e05-s09-events' } as const;
  const insert = (count: number) =>
    db.command({ principal, scopes: [plant], reason: 'E05-S09 batch' }, (tx) =>
      tx.query(
        `insert into core.event (id, event, entity_type, entity_id, entity_version, scope_id, data, context)
       select uuidv7(), 'test.thing.changed', 'test.thing', uuidv7(), 1, $1, '{}', '{}'
        from generate_series(1, $2::integer)`,
        [plant, count],
      ),
    );

  await insert(10);
  const pool = new Pool({ connectionString: db.appUrl });
  const errors: Error[] = [];
  pool.on('error', (error) => errors.push(error));
  const database = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    await withClient({ connectionString: db.appUrl }, async (listener) => {
      const payloads: (string | undefined)[] = [];
      listener.on('notification', ({ payload }) => payloads.push(payload));
      await listener.query('listen northmes_events');
      await expect(
        database.transaction().execute(async (tx) => {
          expect(await publishBatch(tx)).toHaveLength(10);
          throw new Error('abort publication');
        }),
      ).rejects.toThrow('abort publication');
      await listener.query("notify northmes_events, 'rolled back'");

      const { app } = await createTestApp({ modules: ['core'], hostFactory, database: db });
      try {
        await expect.poll(() => payloads, { timeout: 5000 }).toEqual(['rolled back', '10']);
        await insert(2);
        await expect.poll(() => payloads, { timeout: 5000 }).toEqual(['rolled back', '10', '12']);
      } finally {
        await app.close();
      }
      expect(await database.transaction().execute(publishBatch)).toHaveLength(0);
      // A later notification marks the end of delivery, including any from the empty batch.
      await listener.query("notify northmes_events, 'done'");
      await expect.poll(() => payloads.at(-1)).toBe('done');
      expect(payloads).toEqual(['rolled back', '10', '12', 'done']);
    });
    expect(errors).toEqual([]);
  } finally {
    await database.destroy();
  }
});
