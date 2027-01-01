// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unitOf } from '@northmes/contracts';
import { coreLinks } from '@northmes/core-contracts';
import { test as base, expect, type Page } from '@playwright/test';
import pg from 'pg';
import { main as buildPlugin } from '../scripts/plugin-build.mjs';
import { readSecret } from '../scripts/stack/config.mjs';
import { freePort } from '../scripts/stack/ports.mjs';
import { devAdmin, seedCompany, seedPlants } from '../scripts/stack/seed.mjs';
import { checkA11y } from './a11y.ts';
import { routeArgosCsp, snapshot } from './snapshot.ts';
import { stackEnv } from './stack-env.ts';

export { expect };

const root = fileURLToPath(new URL('..', import.meta.url));

/** The two plant addresses in the seeded Demo Works company. */
export const plant = `${seedCompany.slug}/${seedPlants[0]?.slug}`;
export const plantB = `${seedCompany.slug}/${seedPlants[1]?.slug}`;

/** How many times this worker's signIn has signed in. */
let signIns = 0;

/** Give each test client its own sign-in rate limit (#476), including first admins. */
export async function freshSignInClient(page: Page) {
  signIns += 1;
  await page.setExtraHTTPHeaders({
    'x-forwarded-for': `10.0.${(signIns >> 8) & 255}.${signIns & 255}`,
  });
}

/** How many codes each running test has taken so far. */
const codesTaken = new WeakMap<object, number>();

/**
 * An article or group code that no other test uses, such as `NA-3F9A1C`. It comes from the test's
 * title and how many codes the test took before, so it is the same in every run and the Argos
 * screenshots that show it stay the same (ADR 0077).
 */
export function uniqueCode(prefix: string): string {
  const info = base.info();
  const taken = codesTaken.get(info) ?? 0;
  codesTaken.set(info, taken + 1);
  const hash = createHash('sha256')
    .update(JSON.stringify([info.titlePath, info.repeatEachIndex, prefix, taken]))
    .digest('hex');
  return `${prefix}-${hash.slice(0, 6).toUpperCase()}`;
}

/** A worker's own server: its origin, on a database cloned from the stack's seeded one. */
interface Stack {
  readonly origin: string;
  readonly firstCalendarPublished: () => Promise<boolean>;
  readonly createFirstAdmin?: (prefix: string) => ReturnType<typeof firstCompanyAdmin>;
}

function firstCompanyAdmin(env: NodeJS.ProcessEnv, prefix: string) {
  const username = `${prefix.toLowerCase()}.admin`;
  const email = `${username}@example.test`;
  const run = spawnSync(
    process.execPath,
    [
      'apps/backend/dist/main.js',
      'company',
      'create',
      '--name',
      `${prefix} Works`,
      '--admin-username',
      username,
      '--admin-email',
      email,
      '--reason',
      'First plant test',
      '--json',
    ],
    { cwd: root, env, encoding: 'utf8' },
  );
  // Never include the CLI output in a failure: it holds the temporary password.
  if (run.status !== 0) throw new Error(`company create exited with ${run.status}`);
  try {
    const { companyId, temporaryPassword } = JSON.parse(run.stdout);
    if (typeof companyId === 'string' && typeof temporaryPassword === 'string')
      return { companyId, temporaryPassword, email };
  } catch {
    throw new Error('company create returned invalid JSON');
  }
  throw new Error('company create did not create a fresh admin');
}

interface WorkerOptions {
  readonly firstPlant: boolean;
  readonly volumeOrders: boolean | 'quiet-week' | 'workload' | 'long-routing';
  /**
   * The example plugins under examples/ that the worker's server loads, by id, such as
   * example-sidebar-page. The worker builds each with pnpm plugin:build and lists it in a
   * northmes.config.json of its own. A spec sets it with test.use, which gives it its own worker.
   */
  readonly plugins: readonly string[];
}

/**
 * Builds the example plugins `ids` into plugins/ and writes a northmes.config.json that lists them
 * into a fresh folder, and returns its path and a function that removes the folder. With no
 * plugins it returns no file, and the server reads the repository's.
 */
async function configWithPlugins(
  ids: readonly string[],
): Promise<{ file?: string; remove: () => void }> {
  if (ids.length === 0) return { remove: () => {} };
  const errors: string[] = [];
  for (const id of ids) {
    const exitCode = await buildPlugin([id], {
      log: () => {},
      error: (line) => errors.push(line),
      root,
    });
    if (exitCode !== 0) throw new Error(`pnpm plugin:build ${id} failed:\n${errors.join('\n')}`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'northmes-e2e-config-'));
  const file = join(dir, 'northmes.config.json');
  writeFileSync(file, JSON.stringify({ plugins: ids.map((id) => join(root, 'plugins', id)) }));
  return { file, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

interface Fixtures {
  /**
   * Opens href, signs the dev admin in on the sign-in page it leads to, or the seed's dev user
   * `as`, and waits for href.
   */
  signIn: (
    href: string,
    as?: { readonly email: string; readonly password: string },
  ) => Promise<void>;
  /** Signs in, creates an article at plant A through New article, and stays on its page. */
  newArticle: () => Promise<{ code: string; href: string }>;
  /**
   * Fails when the page, in the named state, breaks a WCAG 2.2 A or AA rule that axe checks, and
   * otherwise takes the state's Argos screenshot (ADR 0077). A state that is busy on purpose, such
   * as a list while it loads, passes busy.
   */
  checkA11y: (state: string, options?: { readonly busy?: boolean }) => Promise<void>;
}

/**
 * Runs fixture SQL in the container against postgres or the worker's private clone.
 */
async function asSuperuser(
  env: Record<string, string>,
  sql: string,
  database = 'postgres',
  values?: unknown[],
) {
  const url = new URL(env.DATABASE_URL ?? '');
  const client = new pg.Client({
    host: url.hostname,
    port: Number(url.port),
    user: 'postgres',
    password: readSecret(env.POSTGRES_PASSWORD_FILE ?? ''),
    database,
  });
  client.on('error', () => {});
  await client.connect();
  try {
    return (await client.query(sql, values)).rowCount;
  } finally {
    await client.end();
  }
}

/** Waits for the server's "Listening on" line, and fails with its output when it exits first. */
function listening(server: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(
      () => reject(new Error(`The server did not listen within 60 s:\n${output}`)),
      60_000,
    );
    const read = (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.includes('Listening on')) {
        clearTimeout(timer);
        resolve();
      }
    };
    server.stdout?.on('data', read);
    server.stderr?.on('data', read);
    server.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`The server exited with ${code} before it listened:\n${output}`));
    });
  });
}

export const test = base.extend<Fixtures, { stack: Stack } & WorkerOptions>({
  volumeOrders: [false, { option: true, scope: 'worker' }],
  firstPlant: [false, { option: true, scope: 'worker' }],
  plugins: [[], { option: true, scope: 'worker' }],
  stack: [
    async ({ plugins, volumeOrders, firstPlant }, use, workerInfo) => {
      const env = stackEnv();
      const database = `e2e_${workerInfo.parallelIndex}`;
      // A worker that replaces a failed one gets the same parallelIndex, so an earlier clone goes
      // first. A clone does not copy the database privileges of its template, so the CREATE that
      // bootstrap grants nm_owner is granted again (ADR 0006).
      const template = new URL(env.DATABASE_URL ?? '').pathname.slice(1);
      await asSuperuser(env, `drop database if exists ${database} with (force)`);
      await asSuperuser(env, `create database ${database} template ${template}`);
      await asSuperuser(env, `grant create on database ${database} to nm_owner`);
      if (volumeOrders) {
        const { volumeSql, quietWeekSql, workloadSql, longRoutingSql } = await import(
          './planning/volume.ts'
        );
        const sql =
          volumeOrders === 'workload'
            ? workloadSql
            : volumeOrders === 'quiet-week'
              ? quietWeekSql
              : volumeOrders === 'long-routing'
                ? longRoutingSql
                : volumeSql;
        await asSuperuser(env, sql, database);
      }

      const databaseUrl = new URL(env.DATABASE_URL ?? '');
      databaseUrl.pathname = `/${database}`;
      // The public origin names the port, which Better Auth checks requests against, so the
      // fixture takes a free port rather than PORT=0.
      const port = await freePort();
      const origin = `http://127.0.0.1:${port}`;
      const config = await configWithPlugins(plugins);
      const workerEnv = {
        ...process.env,
        ...env,
        DATABASE_URL: databaseUrl.href,
        NORTHMES_ROLE: 'all',
        PORT: String(port),
        NORTHMES_PUBLIC_ORIGIN: origin,
        ...(config.file ? { NORTHMES_CONFIG: config.file } : {}),
        // The specs sit behind a pretend proxy, so signIn can name a client of its own (#476).
        NORTHMES_TRUSTED_PROXY_HOPS: '1',
      };
      const server = spawn('node', ['apps/backend/dist/main.js'], { cwd: root, env: workerEnv });
      try {
        await listening(server);
        await use({
          origin,
          ...(firstPlant && {
            createFirstAdmin: (prefix: string) => firstCompanyAdmin(workerEnv, prefix),
          }),
          // Only the worker clone exposes which event advanced the board cursor.
          // A full refresh can also come from creating or releasing an order.
          firstCalendarPublished: async () =>
            (await asSuperuser(
              env,
              `select 1 from core.event where scope_id = $1
               and event = 'core.calendar.availability_changed' and position is not null limit 1`,
              database,
              [seedPlants[0]?.id],
            )) === 1,
        });
      } finally {
        // A server that already exited, before it listened or during the tests, emits no second
        // exit, so the fixture waits only for one that still runs.
        if (server.exitCode === null && server.signalCode === null) {
          const exited = new Promise((resolve) => server.once('exit', resolve));
          server.kill('SIGTERM');
          await exited;
        }
        await asSuperuser(env, `drop database if exists ${database} with (force)`);
        config.remove();
      }
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ stack }, use) => {
    await use(stack.origin);
  },
  page: async ({ page }, use) => {
    await routeArgosCsp(page);
    await use(page);
  },
  signIn: async ({ page }, use) => {
    await use(async (href, as = devAdmin) => {
      await freshSignInClient(page);
      await page.goto(href);
      await page.getByLabel('Email').fill(as.email);
      await page.getByLabel('Password', { exact: true }).fill(as.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL((url) => url.pathname === new URL(href, url).pathname);
    });
  },
  checkA11y: async ({ page }, use, testInfo) => {
    await use(async (state, options) => {
      await checkA11y(page, testInfo, state);
      await snapshot(page, state, options);
    });
  },
  newArticle: async ({ page, signIn }, use) => {
    await use(async () => {
      const code = uniqueCode('AR');
      await signIn(coreLinks.articles.new({ plant }).href);
      await page.getByLabel('Article number').fill(code);
      await page.getByLabel('Name', { exact: true }).fill('Mounting plate');
      await page.getByLabel('Stock unit').selectOption({ label: unitOf('PIECE').label });
      await page.getByRole('button', { name: 'Save article' }).click();
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: `Mounting plate Article ${code}`,
          exact: true,
        }),
      ).toBeVisible();
      return { code, href: new URL(page.url()).pathname };
    });
  },
});
