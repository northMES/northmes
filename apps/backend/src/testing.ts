// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomBytes, randomUUIDv7 } from 'node:crypto';
import { type INestApplication, Inject, Injectable, type Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ModuleManifest } from '@northmes/sdk';
import type { HostFactory } from '@northmes/testing';
import { Client, Pool, type PoolClient } from 'pg';
import { AppModule } from './app.module.ts';
import { importServers, inRepoCatalog } from './boot/boot.ts';
import { type CatalogEntry, checkCatalog } from './catalog/check-catalog.ts';
import {
  PublicApiCredentials,
  type PublicApiRequest,
} from './http/public-api/public-api-credentials.ts';
import { migrate } from './migrate/runner.ts';
import { AuthService } from './modules/core/core/access/auth.service.ts';
import { PrincipalService } from './modules/core/core/access/principal.service.ts';
import { PLANT_HEADER, type Principal } from './principal.ts';
import { imageVersion } from './version.ts';
import { pluginWebParts } from './web/plugin-web.ts';
import { builtShellDir } from './web/static-mounts.ts';
import { serveWeb } from './web/web.module.ts';

/**
 * The host factory that createTestApp from @northmes/testing calls (ADR 0041). It runs the boot
 * steps of ADR 0002 that come before listening, in the test process: the catalog of the in-repo
 * modules that `modules` names, then the Nest app with the test's ConfigModule as AppModule's
 * first import and one schema from the Nest modules of those modules. The app
 * listens on nothing. A catalog problem throws one BootError. A provider that fails to build
 * rejects with its error, where Nest would by default abort the process and the Vitest worker with
 * it.
 */
export const hostFactory: HostFactory = createHostFactory();

/**
 * The holders of the test credentials of the public API that givenPublicApiToken handed out in this
 * process, by token.
 */
const publicApiTokens = new Map<string, { readonly userId: string; readonly companyId: string }>();

/**
 * Hands out a test credential of the public API for a user that a test wrote, such as one from
 * givenUser, belonging to the company `companyId`, and returns its Authorization header. Only an app
 * of hostFactoryWithPublicApi accepts it. A test of the server's own credential guard uses a real
 * integration token from givenIntegrationToken instead.
 */
export function givenPublicApiToken({
  userId,
  companyId,
}: {
  readonly userId: string;
  readonly companyId: string;
}): string {
  const token = `nms_test_${randomBytes(16).toString('hex')}`;
  publicApiTokens.set(token, { userId, companyId });
  return `Bearer ${token}`;
}

/**
 * The public family's credential guard in tests (ADR 0073): it accepts the tokens of
 * givenPublicApiToken and nothing else, the web's JWT included. A token acts as its user, with the
 * user's role assignments, at the plant the request names or else at the token's company; a plant
 * the user cannot open throws core.plant_forbidden, as PrincipalService does for the web.
 */
@Injectable()
class TestPublicApiCredentials extends PublicApiCredentials {
  constructor(@Inject(ModuleRef) private readonly moduleRef: ModuleRef) {
    super();
  }

  async resolve({ headers, plant }: PublicApiRequest): Promise<Principal | null> {
    const token = /^Bearer\s+(\S+)$/i.exec(headers.get('authorization') ?? '')?.[1];
    const holder = token === undefined ? undefined : publicApiTokens.get(token);
    if (!holder) return null;
    const principals = this.moduleRef.get(PrincipalService, { strict: false });
    const principal = await principals.forUser(holder.userId, plant);
    return plant === undefined ? { ...principal, companyId: holder.companyId } : principal;
  }
}

/**
 * The host factory of hostFactory, whose public API accepts the test credentials of
 * givenPublicApiToken in place of integration tokens, so a route test sets its principal's
 * permissions directly.
 */
export const hostFactoryWithPublicApi: HostFactory = createHostFactory(
  builtShellDir,
  [],
  TestPublicApiCredentials,
);

/** The host factory of hostFactory, whose app serves the web app built into shellDir. */
export function hostFactoryWithShell(shellDir: string): HostFactory {
  return createHostFactory(shellDir);
}

/**
 * A plugin as a test loads it from its source: its manifest, whose server entry imports the
 * plugin's Nest module, and the folder of its migration files. Vitest's module runner does not
 * apply the resolve hook, so the plugin resolves the host packages from the workspace.
 */
export interface SourcePlugin {
  readonly manifest: ModuleManifest;
  readonly migrationsDir: string;
  /** The web/ folder that pnpm plugin:build writes, for a plugin with screens (ADR 0075). */
  readonly webDir?: string;
}

/** The catalog of the in-repo modules that `modules` names and of `plugins`, checked as boot does. */
function catalogWith(
  plugins: readonly SourcePlugin[],
  modules?: readonly string[],
): CatalogEntry[] {
  const entries: CatalogEntry[] = [
    ...inRepoCatalog(modules ? { modules } : {}),
    ...plugins.map(({ manifest, migrationsDir }) => ({
      manifest,
      kind: 'plugin' as const,
      migrationsDir,
    })),
  ];
  return checkCatalog(entries, { imageVersion: imageVersion() });
}

/** The host factory of hostFactory, whose app loads `plugins` after the in-repo modules. */
export function hostFactoryWithPlugins(plugins: readonly SourcePlugin[]): HostFactory {
  return createHostFactory(builtShellDir, plugins);
}

/**
 * Applies the migration files of `plugins` to the database at ownerUrl, a clone of the template
 * that holds the in-repo modules' files, as pnpm northmes migrate does once a plugin is installed.
 */
export async function migratePlugins(
  ownerUrl: string,
  plugins: readonly SourcePlugin[],
): Promise<void> {
  await migrate({ ownerUrl, catalog: catalogWith(plugins) });
}

/**
 * Builds the app of hostFactory and serves the web app as boot does: the one apps/web builds, or
 * the one in shellDir when it is given. `plugins` load after the in-repo modules, and
 * `publicApiCredentials` is the public API's credential guard, the server's
 * BearerPublicApiCredentials without it.
 */
function createHostFactory(
  shellDir = builtShellDir,
  plugins: readonly SourcePlugin[] = [],
  publicApiCredentials?: Type<PublicApiCredentials>,
): HostFactory {
  return async ({ modules, config, webOrigins }) => {
    const catalog = catalogWith(plugins, modules);
    const servers = await importServers(catalog);
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule.forRoot(config, servers, {
        webOrigins,
        ...(publicApiCredentials ? { publicApiCredentials } : {}),
      }),
      {
        logger: ['error', 'warn'],
        abortOnError: false,
      },
    );
    serveWeb(app, { shellDir, plugins: pluginWebParts(plugins) }, { webOrigins });
    return { app, modules: catalog.map(({ manifest }) => manifest.id) };
  };
}

/** What statementsDuring returns. */
export interface StatementsDuring<Result> {
  /** What fn resolved to. */
  readonly result: Result;
  /** The SQL text of each statement the pool sent while fn ran, in the order it sent them. */
  readonly statements: readonly string[];
  /** SQL in send order for each client, grouped by first acquisition. */
  readonly byClient: readonly (readonly string[])[];
}

/**
 * The pools a statementsDuring call is recording. Two overlapping recordings of one pool would wrap
 * the same clients, count a statement twice and unwrap each other's clients, so the second refuses.
 */
const recording = new WeakSet<Pool>();

/** The SQL text of the first argument of a pg query call: a string or a query config. */
function statementText(query: unknown): string {
  if (typeof query === 'string') return query;
  const text = (query as { text?: unknown } | null)?.text;
  return typeof text === 'string' ? text : '';
}

/**
 * Runs fn and records every statement that the app's nm_app pool sends until fn settles, such as
 * the reads of one GraphQL request. A test counts them, for example to show that the rows a list
 * references are read in one batch and not once per row. The pool's clients are wrapped only while
 * fn runs.
 */
export async function statementsDuring<Result>(
  app: INestApplication,
  fn: () => Promise<Result>,
): Promise<StatementsDuring<Result>> {
  const pool = app.get(Pool);
  if (recording.has(pool)) {
    throw new Error('statementsDuring is already recording this pool; await the first call first');
  }
  recording.add(pool);
  const statements: string[] = [];
  const wrapped = new Map<PoolClient, string[]>();
  // The pool emits acquire before it hands a client out, also an idle one it reuses.
  const wrap = (client: PoolClient) => {
    if (wrapped.has(client)) return;
    const sent: string[] = [];
    wrapped.set(client, sent);
    const query: (...args: unknown[]) => unknown = client.query;
    client.query = ((...args: unknown[]) => {
      const text = statementText(args[0]);
      statements.push(text);
      sent.push(text);
      return Reflect.apply(query, client, args);
    }) as PoolClient['query'];
  };
  pool.on('acquire', wrap);
  try {
    const result = await fn();
    return { result, statements, byClient: [...wrapped.values()] };
  } finally {
    recording.delete(pool);
    pool.off('acquire', wrap);
    // Each client reads query from pg's Client prototype again.
    for (const client of wrapped.keys()) Reflect.deleteProperty(client, 'query');
  }
}

/** Runs fn in one transaction as core's owner role, on a connection that logs in as nm_owner. */
async function asCoreOwner<Result>(
  ownerUrl: string,
  fn: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = new Client({ connectionString: ownerUrl });
  client.on('error', () => {});
  await client.connect();
  try {
    await client.query('begin');
    await client.query('set local role nm_mod_core');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } finally {
    await client.end();
  }
}

/**
 * Runs one statement as core's owner role, which the row-level security policies do not bind, and
 * returns its rows: for a test that reads core's tables across companies or without scopes.
 */
export function queryAsCore<Row extends Record<string, unknown> = Record<string, unknown>>(
  ownerUrl: string,
  sql: string,
  params: readonly unknown[] = [],
): Promise<Row[]> {
  return asCoreOwner(ownerUrl, async (client) => (await client.query<Row>(sql, [...params])).rows);
}

/** A company and its plants, as givenCompany writes them. */
export interface GivenCompany {
  /** The company's id: its node in core.scope and its core.company row. */
  readonly company: string;
  /** The plants' scope ids, plant number 1 first. */
  readonly plants: readonly string[];
  /** The plants' slugs, in the order of plants. */
  readonly slugs: readonly string[];
}

export interface GivenCompanyOptions {
  /** The company's name. It defaults to one made of the company's id. */
  readonly name?: string;
  /** How many plants the company gets, with fresh ids. It defaults to one. */
  readonly plants?: number;
  /** The ids of the plants, such as ids from given.plant(), instead of fresh ones. */
  readonly plantIds?: readonly string[];
  /** The plants' names, which also set how many plants the company gets. */
  readonly plantNames?: readonly string[];
}

/**
 * Writes a company and its plants as core's owner role (ADR 0007): the Better Auth organization
 * with the company's id as its slug (ADR 0066), the company's node in core.scope and its
 * core.company row, and for each plant its node, with the span of plant number k,
 * [k << 32, (k + 1) << 32), and its core.plant row with a fresh slug. Ids are fresh uuidv7s
 * unless plantIds names the plants'.
 */
export function givenCompany(
  ownerUrl: string,
  { name, plants, plantIds, plantNames }: GivenCompanyOptions = {},
): Promise<GivenCompany> {
  const count = plantIds?.length ?? plantNames?.length ?? plants ?? 1;
  const ids = plantIds ?? Array.from({ length: count }, () => randomUUIDv7());
  return asCoreOwner(ownerUrl, async (client) => {
    const company = randomUUIDv7();
    const companyName = name ?? `Company ${company}`;
    const { rows } = await client.query<{ id: string }>(
      `insert into auth.organization (name, slug, "createdAt") values ($1, $2, now())
       returning id`,
      [companyName, company],
    );
    await client.query(
      `insert into core.scope (id, company_id, parent_id, kind, span)
       values ($1, $1, null, 'company', '(,)')`,
      [company],
    );
    await client.query('insert into core.company (id, organization_id, name) values ($1, $2, $3)', [
      company,
      rows[0]?.id,
      companyName,
    ]);
    const slugs: string[] = [];
    for (const [index, plant] of ids.entries()) {
      const k = index + 1;
      const slug = `plant-${randomBytes(5).toString('hex')}`;
      await client.query(
        `insert into core.scope (id, company_id, parent_id, kind, span)
         values ($1, $2, $2, 'plant', int8range($3::int8 << 32, ($3::int8 + 1) << 32))`,
        [plant, company, k],
      );
      await client.query(
        'insert into core.plant (id, company_id, slug, name) values ($1, $2, $3, $4)',
        [plant, company, slug, plantNames?.[index] ?? `Plant ${k}`],
      );
      slugs.push(slug);
    }
    return { company, plants: ids, slugs };
  });
}

/** An article as givenArticle and givenArticles write it. */
export interface GivenArticleOptions {
  /** The article's id. It defaults to one that Postgres makes with uuidv7(). */
  readonly id?: string;
  readonly code: string;
  readonly name: string;
  /**
   * The scope ids of the plants the article is assigned to. A plant that core.plant does not hold
   * becomes the one plant of a fresh company, as signInAt does.
   */
  readonly plants?: readonly string[];
  /** Assigns the article to All plants of its company. */
  readonly allPlants?: boolean;
  /** The article's company, which an article without plants needs. */
  readonly company?: string;
  /** When the article last changed. It defaults to the time of the insert. */
  readonly updatedAt?: Date;
  /** When the article was archived. It defaults to null, an active article. */
  readonly archivedAt?: Date;
}

/** The company of each plant that core.plant holds, by plant, read as core's owner role. */
async function companiesOfPlants(
  ownerUrl: string,
  plants: readonly string[],
): Promise<Map<string, string>> {
  if (plants.length === 0) return new Map();
  const rows = await queryAsCore<{ id: string; company_id: string }>(
    ownerUrl,
    'select id, company_id from core.plant where id = any($1::uuid[])',
    [plants],
  );
  return new Map(rows.map((row) => [row.id, row.company_id]));
}

/**
 * Writes articles in one transaction as core's owner role (ADR 0073): each at its company's node,
 * assigned to its plants or to All plants, with its edit scope at the one plant it is assigned to
 * and at the company otherwise. Returns their ids in their order.
 */
export async function givenArticles(
  ownerUrl: string,
  articles: readonly GivenArticleOptions[],
): Promise<string[]> {
  const plants = [...new Set(articles.flatMap((article) => article.plants ?? []))];
  const companyOf = await companiesOfPlants(ownerUrl, plants);
  for (const plant of plants) {
    if (!companyOf.has(plant)) {
      companyOf.set(plant, (await givenCompany(ownerUrl, { plantIds: [plant] })).company);
    }
  }
  const rows = articles.map((article) => {
    const { plants: assigned = [], allPlants = false } = article;
    const companies = assigned.map((plant) => companyOf.get(plant));
    const companyId = article.company ?? companies[0];
    if (!companyId) throw new Error('givenArticles: an article without plants needs its company');
    if (companies.some((each) => each !== companyId)) {
      throw new Error('givenArticles: the plants of an article belong to its company');
    }
    const [only] = assigned;
    const editScope = assigned.length === 1 && !allPlants && only ? only : companyId;
    return { ...article, companyId, editScope, assigned };
  });
  // Postgres makes a missing id with uuidv7(), which grows within one session, so the ids follow
  // the order of the articles as a list's tie-breaker reads it.
  return asCoreOwner(ownerUrl, async (client) => {
    const ids: string[] = [];
    for (const row of rows) {
      const { rows: inserted } = await client.query<{ id: string }>(
        `insert into core.article
           (id, scope_id, company_id, scope_span, edit_scope_id, all_plants, code, name,
            updated_at, archived_at)
         select coalesce($1::uuid, uuidv7()), s.id, s.company_id, s.span, $3, $4, $5, $6,
                coalesce($7, now()), $8
           from core.scope s where s.id = $2
         returning id`,
        [
          row.id ?? null,
          row.companyId,
          row.editScope,
          row.allPlants ?? false,
          row.code,
          row.name,
          row.updatedAt ?? null,
          row.archivedAt ?? null,
        ],
      );
      const id = inserted[0]?.id;
      if (!id) throw new Error(`givenArticles: no company ${row.companyId} in core.scope`);
      for (const plant of row.assigned) {
        await client.query(
          `insert into core.article_plant (article_id, plant_id, scope_id, edit_scope_id)
           values ($1, $2, $3, $4)`,
          [id, plant, row.companyId, row.editScope],
        );
      }
      ids.push(id);
    }
    return ids;
  });
}

/** Writes one article as givenArticles does and returns its id. */
export async function givenArticle(
  ownerUrl: string,
  article: GivenArticleOptions,
): Promise<string> {
  const [id] = await givenArticles(ownerUrl, [article]);
  if (!id) throw new Error('givenArticle: no article was written');
  return id;
}

/** A role a test user holds: the permission keys of a role assigned at one scope node. */
export interface Grant {
  readonly scopeId: string;
  readonly permissions: readonly string[];
}

/**
 * Gives a user, for each grant, a custom role of the grant's company that holds its permissions,
 * assigned at the grant's scope, as core's owner role.
 */
export function grantRoles(
  ownerUrl: string,
  userId: string,
  grants: readonly Grant[],
): Promise<void> {
  return asCoreOwner(ownerUrl, async (client) => {
    for (const { scopeId, permissions } of grants) {
      const key = `test-${randomBytes(6).toString('hex')}`;
      const { rows } = await client.query<{ id: string }>(
        `insert into core.role (company_id, key, name, permissions, origin)
         select company_id, $2, $2, $3, 'custom' from core.scope where id = $1
         returning id`,
        [scopeId, key, permissions],
      );
      const roleId = rows[0]?.id;
      if (!roleId) throw new Error(`grantRoles: no scope ${scopeId} in core.scope`);
      await client.query(
        `insert into core.role_assignment (user_id, company_id, scope_id, role_id)
         select $1, company_id, id, $3 from core.scope where id = $2`,
        [userId, scopeId, roleId],
      );
    }
  });
}

/**
 * Gives a user a role at a scope node of the role's company, as core's owner role, and returns the
 * assignment's id.
 */
export function givenAssignment(
  ownerUrl: string,
  { userId, roleId, scopeId }: { userId: string; roleId: string; scopeId: string },
): Promise<string> {
  return asCoreOwner(ownerUrl, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `insert into core.role_assignment (user_id, company_id, scope_id, role_id)
       select $1, company_id, id, $3 from core.scope where id = $2
       returning id`,
      [userId, scopeId, roleId],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error(`givenAssignment: no scope ${scopeId} in core.scope`);
    return id;
  });
}

/**
 * Writes a user straight into auth.user, without a password, and grants it roles. Such a user
 * cannot sign in; a test of can() or of the principal's scopes reads its principal directly.
 */
export async function givenUser(ownerUrl: string, grants: readonly Grant[]): Promise<string> {
  const userId = randomUUIDv7();
  const username = `user_${randomBytes(6).toString('hex')}`;
  await asCoreOwner(ownerUrl, (client) =>
    client.query(
      `insert into auth."user" (id, name, email, "emailVerified", username)
       values ($1, $2, $3, false, $2)`,
      [userId, username, `${username}@example.invalid`],
    ),
  );
  await grantRoles(ownerUrl, userId, grants);
  return userId;
}

/** How many client addresses fromNewClient has handed out in this process. */
let clients = 0;

/**
 * The X-Forwarded-For header of a request from a client address that no other request of this
 * process names. A test app trusts one proxy hop (configForTest), so the server takes the address
 * as the client's, and Better Auth's throttle on sign-in counts the request apart from every other
 * test's (#476).
 */
export function fromNewClient(): { readonly 'x-forwarded-for': string } {
  clients += 1;
  return {
    'x-forwarded-for': `10.${(clients >> 16) & 255}.${(clients >> 8) & 255}.${clients & 255}`,
  };
}

/**
 * The Origin header of a request from the web app on the API's own origin,
 * NORTHMES_PUBLIC_ORIGIN, as a browser sends it on every POST. Password sign-in and the other
 * Better Auth POST routes refuse a request without it (ADR 0011).
 */
export function fromBrowser(app: INestApplication): { readonly origin: string } {
  return { origin: app.get(ConfigService).getOrThrow<string>('NORTHMES_PUBLIC_ORIGIN') };
}

/** A user that signIn created and signed in. */
export interface SignedIn {
  readonly userId: string;
  readonly username: string;
  /** The email the user signs in with, under the reserved .test domain. */
  readonly email: string;
  readonly password: string;
  /** The Authorization header of its requests: Bearer and the JWT for the web. */
  readonly authorization: string;
}

/**
 * Creates a user with a password through Better Auth, grants it roles, and signs it in the way the
 * web does (ADR 0010): POST /api/auth/sign-in/email from NORTHMES_PUBLIC_ORIGIN, as a browser
 * sends it, then GET /api/auth/token with the session
 * token from set-auth-token as its bearer token, which answers with a JWT. The app must listen.
 */
export async function signIn(
  app: INestApplication,
  ownerUrl: string,
  grants: readonly Grant[],
): Promise<SignedIn> {
  const username = `user_${randomBytes(6).toString('hex')}`;
  const email = `${username}@example.test`;
  const password = randomBytes(16).toString('hex');
  const { user } = await app.get(AuthService).createUser({ username, email, password });
  await grantRoles(ownerUrl, user.id, grants);
  const url = await app.getUrl();
  const signedIn = await fetch(`${url}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...fromBrowser(app), ...fromNewClient() },
    body: JSON.stringify({ email, password }),
  });
  const sessionToken = signedIn.headers.get('set-auth-token');
  if (!signedIn.ok || !sessionToken) {
    throw new Error(`signIn: sign-in answered ${signedIn.status}: ${await signedIn.text()}`);
  }
  const token = await fetch(`${url}/api/auth/token`, {
    headers: { authorization: `Bearer ${sessionToken}`, ...fromNewClient() },
  });
  if (!token.ok) {
    throw new Error(`signIn: /api/auth/token answered ${token.status}: ${await token.text()}`);
  }
  const { token: jwt } = (await token.json()) as { token: string };
  return { userId: user.id, username, email, password, authorization: `Bearer ${jwt}` };
}

/**
 * Signs in a user who holds every installed permission at `plant`, a plant's scope id, which
 * becomes the one plant of a fresh company unless core.plant holds it already, and returns the
 * headers of a request at that plant: the JWT, and the plant's slug in x-northmes-plant. The user
 * reads the plant and the company above it and writes the plant, as a plant planner does (ADR
 * 0008). The app must listen.
 */
export async function signInAt(
  app: INestApplication,
  ownerUrl: string,
  plant: string,
): Promise<Record<string, string>> {
  const { slug, permissions } = await asCoreOwner(ownerUrl, async (client) => {
    const found = await client.query<{ slug: string }>(
      'select slug from core.plant where id = $1',
      [plant],
    );
    const { rows } = await client.query<{ key: string }>(
      'select key from core.permission where installed order by key',
    );
    return { slug: found.rows[0]?.slug, permissions: rows.map(({ key }) => key) };
  });
  const plantSlug = slug ?? (await givenCompany(ownerUrl, { plantIds: [plant] })).slugs[0] ?? '';
  const { authorization } = await signIn(app, ownerUrl, [{ scopeId: plant, permissions }]);
  return { authorization, [PLANT_HEADER]: plantSlug };
}

/** An integration token that givenIntegrationToken created through core.createIntegrationToken. */
export interface GivenIntegrationToken {
  /** The id of its core.credential row. */
  readonly id: string;
  /** The secret, which only the answer of core.createIntegrationToken holds. */
  readonly secret: string;
  /** The Authorization header of a public API request with the token: Bearer and the secret. */
  readonly authorization: string;
  /** Revokes the token through core.revokeIntegrationToken, as the Company admin who created it. */
  revoke(): Promise<void>;
}

export interface GivenIntegrationTokenOptions {
  /** The company the token belongs to, such as one from givenCompany. */
  readonly companyId: string;
  /** The company node or one plant node of the company, where the token holds its role. */
  readonly scopeId: string;
  /** The permissions of the token's one role, a custom role of the company that this writes. */
  readonly permissions: readonly string[];
  /** The days until the token expires; without it, core.createIntegrationToken's default. */
  readonly expiresInDays?: number;
}

/** Sends one GraphQL document to the app as `authorization` and throws on any error. */
async function graphqlAs<Data>(
  app: INestApplication,
  authorization: string,
  document: string,
  variables: Record<string, unknown>,
): Promise<Data> {
  const response = await fetch(`${await app.getUrl()}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization },
    body: JSON.stringify({ query: document, variables }),
  });
  const answer = (await response.json()) as { data?: Data | null; errors?: unknown[] };
  if (answer.errors || !answer.data) {
    throw new Error(`graphqlAs: the answer has errors: ${JSON.stringify(answer.errors)}`);
  }
  return answer.data;
}

/**
 * Creates an integration token the way a Company admin does under Settings, Integrations (ADR
 * 0073): it writes a custom role of the company with `permissions`, signs in a user with core's
 * Company admin role at the company, a member of the company's Better Auth organization, and calls
 * coreCreateIntegrationToken in company settings with the token bound to `scopeId`. The app must
 * listen.
 */
export async function givenIntegrationToken(
  app: INestApplication,
  ownerUrl: string,
  { companyId, scopeId, permissions, expiresInDays }: GivenIntegrationTokenOptions,
): Promise<GivenIntegrationToken> {
  const { roleId, adminRoleId, organizationId } = await asCoreOwner(ownerUrl, async (client) => {
    const key = `test-${randomBytes(6).toString('hex')}`;
    const role = await client.query<{ id: string }>(
      `insert into core.role (company_id, key, name, permissions, origin)
       values ($1, $2, $2, $3, 'custom') returning id`,
      [companyId, key, permissions],
    );
    const admin = await client.query<{ id: string }>(
      `select id from core.role where company_id = $1 and key = 'core-company-admin'`,
      [companyId],
    );
    const company = await client.query<{ organization_id: string }>(
      'select organization_id from core.company where id = $1',
      [companyId],
    );
    return {
      roleId: role.rows[0]?.id ?? '',
      adminRoleId: admin.rows[0]?.id ?? '',
      organizationId: company.rows[0]?.organization_id ?? '',
    };
  });
  const { userId, authorization } = await signIn(app, ownerUrl, []);
  await givenAssignment(ownerUrl, { userId, roleId: adminRoleId, scopeId: companyId });
  await app.get(AuthService).addToOrganization(userId, organizationId);
  const { coreCreateIntegrationToken: created } = await graphqlAs<{
    coreCreateIntegrationToken: { secret: string; token: { id: string; version: number } };
  }>(
    app,
    authorization,
    `mutation ($input: CoreCreateIntegrationTokenInput!) {
      coreCreateIntegrationToken(input: $input) { secret token { id version } }
    }`,
    {
      input: {
        id: randomUUIDv7(),
        companyId,
        name: `Test token ${randomBytes(3).toString('hex')}`,
        scopeId,
        roleIds: [roleId],
        ...(expiresInDays === undefined ? {} : { expiresInDays }),
      },
    },
  );
  const { secret, token } = created;
  return {
    id: token.id,
    secret,
    authorization: `Bearer ${secret}`,
    revoke: async () => {
      await graphqlAs(
        app,
        authorization,
        `mutation ($input: CoreRevokeIntegrationTokenInput!) {
          coreRevokeIntegrationToken(input: $input) { id }
        }`,
        { input: { id: token.id, expectedVersion: token.version } },
      );
    },
  };
}
