// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { inspect } from 'node:util';
import { Logger } from '@nestjs/common';
import { hostFactory } from '@northmes/backend/testing';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { createTestApp, given, query, type TestApp, useTestDatabase } from '@northmes/testing';
import { CompiledQuery, type Generated } from 'kysely';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from '../../../../scripts/gen-migration.mjs';
import { checkCatalog } from '../../src/catalog/check-catalog.ts';
import { readOnly } from '../../src/db/scoped-database.ts';
import { migrate } from '../../src/migrate/runner.ts';
import { type Principal, runAs } from '../../src/principal.ts';
import { imageVersion, inRepoModule } from '../fixtures/catalog.ts';

// The owner role of a module belongs to the server, which the other test files share, so this file
// migrates a module of its own.
const moduleId = 'scoped-database';

/** What a connection reports about its login and its scope settings. */
interface Session {
  user: string;
  pid: number;
  readScopes: string | null;
  writeScopes: string | null;
  userId: string | null;
}

/** Selects a Session row. missing_ok is true, so a setting that was never set reads as null. */
const sessionQuery = `select current_user as "user", pg_backend_pid() as pid,
  current_setting('northmes.read_scopes', true) as "readScopes",
  current_setting('northmes.write_scopes', true) as "writeScopes",
  current_setting('northmes.user_id', true) as "userId"`;

/** The Kysely table types of the fixture module, written by hand. */
interface FixtureDatabase {
  'scoped_database.work_note': {
    id: Generated<string>;
    scope_id: string;
    version: Generated<number>;
  };
}

describe('ScopedDatabase', () => {
  const db = useTestDatabase();
  const plantA = given.plant();
  const plantB = given.plant();
  let migrationsDir: string | undefined;
  let testApp: TestApp | undefined;

  beforeAll(async () => {
    migrationsDir = mkdtempSync(join(tmpdir(), 'northmes-scoped-'));
    const { path, sql } = render({
      module: moduleId,
      slug: 'work_note',
      now: new Date('2026-10-08T12:00:00Z'),
    });
    writeFileSync(join(migrationsDir, basename(path)), sql);
    const catalog = checkCatalog([{ ...inRepoModule(moduleId), migrationsDir }], { imageVersion });
    await migrate({ ownerUrl: db.ownerUrl, catalog });
    for (const plant of [plantA, plantB]) {
      await db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
        (tx) => tx.query('insert into scoped_database.work_note (scope_id) values ($1)', [plant]),
      );
    }
    testApp = await createTestApp({ modules: [], hostFactory, database: db });
  });

  // Vitest runs the afterAll hooks of a block last registered first, so the app and its pool close
  // before useTestDatabase drops the database.
  afterAll(async () => {
    await testApp?.app.close();
    if (migrationsDir) rmSync(migrationsDir, { recursive: true, force: true });
  });

  /** The app's ScopedDatabase. */
  function scopedDatabase(): ScopedDatabase<FixtureDatabase> {
    if (!testApp) throw new Error('the test app did not start');
    return testApp.app.get(DATABASE);
  }

  /** The app's nm_app pool, which the ScopedDatabase runs on. */
  function pool(): Pool {
    if (!testApp) throw new Error('the test app did not start');
    return testApp.app.get(Pool);
  }

  /** A principal that reads and writes `plant` alone. */
  function principalAt(plant: string): Principal {
    return {
      userId: '019a0000-0000-7000-8000-0000000000e1',
      plantId: plant,
      readScopes: [plant],
      writeScopes: [plant],
      scopes: new Map(),
    };
  }

  /** The scope ids of the work notes that one transaction reads as `principal`. */
  function scopesReadAs(principal: Principal | null): Promise<string[]> {
    return runAs(principal, () =>
      scopedDatabase().transaction(async (tx) => {
        const rows = await tx.selectFrom('scoped_database.work_note').select('scope_id').execute();
        return rows.map((row) => row.scope_id);
      }),
    );
  }

  it("E02-S04 a transaction for plant A reads plant A's rows and none of plant B's", async () => {
    const scopes = await scopesReadAs(principalAt(plantA));

    expect(scopes).toEqual([plantA]);
  });

  it('E02-S04 a transaction without a plant reads zero rows', async () => {
    // A request without a valid bearer token has no principal.
    const scopes = await scopesReadAs(null);

    expect(scopes).toEqual([]);
  });

  it('E02-S04 the pool connects as nm_app and sets scopes only inside the transaction', async () => {
    const inside = await runAs(principalAt(plantA), () =>
      scopedDatabase().transaction(async (tx) => {
        const { rows } = await tx.executeQuery<Session>(CompiledQuery.raw(sessionQuery));
        return rows[0];
      }),
    );
    // The pool hands out the connection released last, the one the transaction ran on; the
    // backend pid shows that it is.
    const {
      rows: [after],
    } = await pool().query<Session>(sessionQuery);

    expect(inside).toEqual({
      user: 'nm_app',
      pid: expect.any(Number),
      readScopes: `{${plantA}}`,
      writeScopes: `{${plantA}}`,
      userId: principalAt(plantA).userId,
    });
    // A transaction-local setting reads as an empty string once its transaction ends (ADR 0008).
    expect(after).toEqual({
      user: 'nm_app',
      pid: inside?.pid,
      readScopes: '',
      writeScopes: '',
      userId: '',
    });
  });

  it('ADR0078 a transaction without a principal sets no user', async () => {
    const inside = await runAs(null, () =>
      scopedDatabase().transaction(async (tx) => {
        const { rows } = await tx.executeQuery<Session>(CompiledQuery.raw(sessionQuery));
        return rows[0];
      }),
    );

    expect(inside).toMatchObject({ readScopes: '{}', writeScopes: '{}', userId: '' });
  });

  it('E02-S04 after Postgres ends an idle connection of the pool, the server logs it without its connection settings and the next transaction runs', async () => {
    const appPassword = decodeURIComponent(new URL(db.appUrl).password);
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    try {
      // The transaction leaves its connection idle in the pool.
      await scopesReadAs(principalAt(plantA));

      // A restart, pg_terminate_backend or idle_session_timeout ends a connection the same way.
      // nm_app may end the other connections of its own role. pg-pool drops each ended client and
      // emits error on the pool, with the client and its password on the error.
      await query(
        db.appUrl,
        `select pg_terminate_backend(pid)
           from pg_stat_activity
          where datname = current_database() and usename = 'nm_app' and pid <> pg_backend_pid()`,
      );
      await vi.waitFor(() => expect(pool().totalCount).toBe(0));

      expect(warned).toHaveBeenCalledWith(
        'The nm_app pool dropped an idle connection after error 57P01: terminating connection due to administrator command',
      );
      expect(inspect(warned.mock.calls, { depth: null })).not.toContain(appPassword);
      expect(await scopesReadAs(principalAt(plantA))).toEqual([plantA]);
    } finally {
      warned.mockRestore();
    }
  });

  it('ADR0073-W3 a transaction inside readOnly reads its rows and refuses a write with 25006', async () => {
    const principal = principalAt(plantA);

    const scopes = await readOnly(() => scopesReadAs(principal));
    const write = await readOnly(() =>
      runAs(principal, () =>
        scopedDatabase().transaction((tx) =>
          tx.insertInto('scoped_database.work_note').values({ scope_id: plantA }).execute(),
        ),
      ),
    ).catch((error: unknown) => error);
    // Keep the committed write out of the two plants used by the visibility checks.
    const writePlant = given.plant();
    const afterwards = await runAs(principalAt(writePlant), () =>
      scopedDatabase().transaction((tx) =>
        tx
          .insertInto('scoped_database.work_note')
          .values({ scope_id: writePlant })
          .returning('scope_id')
          .execute(),
      ),
    );

    expect(scopes).toEqual([plantA]);
    expect(write).toMatchObject({ code: '25006' });
    expect(afterwards).toEqual([{ scope_id: writePlant }]);
  });
});
