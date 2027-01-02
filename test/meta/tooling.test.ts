// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GraphQLSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import vitestConfig from '../../vitest.config.ts';

interface TurboConfig {
  globalDependencies?: string[];
  tasks?: Record<string, { cache?: boolean; env?: string[] }>;
}

interface BiomeConfig {
  root?: boolean;
  files?: { includes?: string[] };
  linter?: {
    enabled?: boolean;
    rules?: {
      preset?: string;
      a11y?: { preset?: string };
      suspicious?: { noFocusedTests?: string; noSkippedTests?: string };
    };
  };
}

interface TsConfig {
  compilerOptions?: {
    strict?: boolean;
    moduleResolution?: string;
    customConditions?: string[];
    experimentalDecorators?: boolean;
    emitDecoratorMetadata?: boolean;
    useDefineForClassFields?: boolean;
  };
}

interface VitestConfig {
  resolve?: { conditions?: string[] };
  ssr?: { resolve?: { conditions?: string[] } };
  environments?: Record<string, { resolve?: { conditions?: string[] } }>;
  test?: { projects?: { extends?: boolean; test?: { name?: string } }[] };
}

interface WorkspaceConfig {
  catalog?: Record<string, string>;
}

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

interface Lockfile {
  snapshots?: Record<string, unknown>;
}

const root = fileURLToPath(new URL('../../', import.meta.url));

// An exact pin, with no range operator, so Renovate moves it and nothing else does.
const exactVersion = /^\d+\.\d+\.\d+$/;
// An exact pin of a prerelease, for the UI SDK packages that are in beta (ADR 0094).
const exactPrerelease = /^\d+\.\d+\.\d+-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;

function readText(path: string): string {
  return readFileSync(`${root}${path}`, 'utf8');
}

function readJson<T>(path: string): T {
  return JSON.parse(readText(path)) as T;
}

function readWorkspace(): WorkspaceConfig {
  return parse(readText('pnpm-workspace.yaml')) as WorkspaceConfig;
}

// The lockfile's snapshot keys for one package.
function resolutions(name: string): string[] {
  const keys = Object.keys((parse(readText('pnpm-lock.yaml')) as Lockfile).snapshots ?? {});

  return keys.filter((key) => key.startsWith(`${name}@`));
}

function readDevDependencies(): Record<string, string> {
  return readJson<PackageJson>('package.json').devDependencies ?? {};
}

interface RdjsonReport {
  diagnostics?: {
    code?: { value?: string };
    location?: { path?: string; range?: { start?: { line?: number } } };
    severity?: string;
  }[];
}

const biomeBin = createRequire(import.meta.url).resolve('@biomejs/biome/bin/biome');

describe('engineering decisions', () => {
  const modulePath = 'apps/web/src/modules/planning/screen.tsx';
  const domain = 'modules/planning/domain/src/compare.ts';

  it('keeps scheduling independent of the clock, randomness and machine locale', () => {
    const source = `Date.now();
new Date();
Temporal.Now.instant();
Math.random();
crypto.randomUUID();
a.localeCompare(b);
new Intl.Collator('sv');
new Date(savedInstant);
compare(a, b, now);
globalThis.Date.now();
globalThis.crypto.randomUUID();
globalThis.Math.random();
globalThis.Temporal.Now.instant();`;
    expect(
      lintErrors({ [domain]: source, 'modules/planning/domain/test/suite.ts': source }, 'plugin'),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13].map((line) => ({ path: domain, line })));
  });

  it('routes module requests through the configured client', () => {
    const source = `fetch(url);
window.fetch(url);
globalThis.fetch(url);
self.fetch(url);
client.query({ query });
client.refetch();`;
    expect(
      lintErrors({ [modulePath]: source, 'packages/web-sdk/src/client.ts': source }, 'plugin'),
    ).toEqual([1, 2, 3, 4].map((line) => ({ path: modulePath, line })));
  });

  it('uses the shell announcement queue for module status changes', () => {
    const source = `const a = <div role="alert">Failed</div>;
const b = <span role='status'>Saved</span>;
const c = <p aria-live="polite">Ready</p>;
const d = <p aria-live="assertive">Failed</p>;
const e = <p role="note">Note</p>;
announce('Saved');`;
    expect(
      lintErrors(
        { [modulePath]: source, 'apps/web/src/ui/primitives/alert.tsx': source },
        'plugin',
      ),
    ).toEqual([1, 2, 3, 4].map((line) => ({ path: modulePath, line })));
  });

  it('keeps display formatting in contracts and allows browser zone detection', () => {
    const source = `new Intl.NumberFormat('sv-SE');
Intl.DateTimeFormat('sv-SE');
new Intl.DurationFormat();
amount.toLocaleString('en-GB');
date.toLocaleDateString();
date.toLocaleTimeString();
Intl.DateTimeFormat().resolvedOptions().timeZone;
formatNumber(amount, formats);`;
    expect(
      lintErrors(
        { [modulePath]: source, 'packages/contracts/src/format/date.ts': source },
        'plugin',
      ),
    ).toEqual([1, 2, 3, 4, 5, 6].map((line) => ({ path: modulePath, line })));
  });

  it('rejects browser-local Date operations but allows UTC and explicit plant zones', () => {
    const source = `date.getHours();
date.setMonth(1);
date.getTimezoneOffset();
new Date(2027, 2, 28);
date.getUTCHours();
date.getTime();
instant.toZonedDateTimeISO(zone);
new Date('2027-03-28T02:30');
Date.parse("2027-10-31T02:30:00.123");
new Date('2027-03-28T02:30Z');
Date.parse('2027-10-31T02:30:00+02:00');`;
    expect(lintErrors({ [modulePath]: source }, 'plugin')).toEqual(
      [1, 2, 3, 4, 8, 9].map((line) => ({ path: modulePath, line })),
    );
  });

  it('keeps runtime Temporal installation in host entries', () => {
    const source = `import { Temporal } from 'temporal-polyfill';
import 'temporal-polyfill/global';
await import('temporal-polyfill');
import type {} from 'temporal-polyfill/types/global';
Temporal.Instant.from(value);
export { Temporal as Clock } from 'temporal-polyfill';
import 'temporal-polyfill/full/global';
import { Temporal as Other } from '@js-temporal/polyfill';
import impl from 'temporal-polyfill/implementation';
import type { Temporal as Types } from 'temporal-polyfill';`;
    expect(lintErrors({ [domain]: source, 'apps/web/src/main.tsx': source }, 'plugin')).toEqual(
      [1, 2, 3, 6, 7, 8, 9].map((line) => ({ path: domain, line })),
    );
  });

  it('keeps public UI and web SDK exports explicit', () => {
    const source = `export * from './private.ts';\nexport { Button } from './button.ts';`;
    const paths = ['packages/ui/src/index.ts', 'packages/web-sdk/src/index.ts'];
    expect(
      lintErrors(
        Object.fromEntries(paths.map((path) => [path, source])),
        'lint/performance/noReExportAll',
      ),
    ).toEqual(paths.map((path) => ({ path, line: 1 })));
  });

  it('keeps transport and routing dependencies out of the shared UI package', () => {
    const path = 'packages/ui/src/table.tsx';
    const source = `import '@apollo/client/react';
import '@tanstack/react-router';
import 'graphql';
import '@northmes/contracts';
import 'react';
import '@ui-sdk/react';
import '@northmes/web-sdk';
import type { Client } from '@northmes/web-sdk/client';`;
    expect(lintErrors({ [path]: source }, 'lint/style/noRestrictedImports')).toEqual(
      [1, 2, 3, 6, 7, 8].map((line) => ({ path, line })),
    );
  });

  it('uses observable page conditions instead of Playwright sleeps', () => {
    const path = 'e2e/workflow.spec.ts';
    const source = `await page.waitForTimeout(100);\nawait expect(dialog).toBeVisible();`;
    expect(lintErrors({ [path]: source }, 'plugin')).toEqual([{ path, line: 1 }]);
  });
});

describe('Quantity precision', () => {
  it('rejects defaulted and asserted quantities, unary plus and integer parsing', () => {
    const path = 'apps/web/src/modules/planning/orders.ts';
    const source = [
      "Number(order.quantity ?? '0');",
      'Number(order.quantity!);',
      'const amount = +order.quantity;',
      'Number.parseInt(order.quantity, 10);',
      'parseInt(order.quantity, 10);',
      'parseInt(goodQuantity);',
      'Number.parseInt(row.scrapQuantity);',
      'Number(order.quantity !== undefined);',
      "Number((order.quantity ?? '0') === '0');",
      'const flag = +(order.quantity > 0);',
      'const label = prefix + order.quantity;',
      'Number.parseInt(pieces, 10);',
      'parseInt(order.sequence, 10);',
      "Number(order.priority ?? '0');",
    ].join('\n');
    expect(lintErrors({ [path]: source }, 'plugin')).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((line) => ({ path, line })),
    );
  });

  it('rejects defaulted quantities in float and integer parsers with or without a radix', () => {
    const path = 'apps/web/src/modules/planning/rows.ts';
    const source = [
      "parseFloat(order.quantity ?? '0');",
      "Number.parseFloat(order.quantity ?? '0');",
      "parseInt(order.quantity ?? '0');",
      "Number.parseInt(order.quantity ?? '0');",
      "parseInt(order.quantity ?? '0', 10);",
      "Number.parseInt(order.quantity ?? '0', 10);",
      "Number.parseInt(order.priority ?? '0', 10);",
    ].join('\n');
    expect(lintErrors({ [path]: source }, 'plugin')).toEqual(
      [1, 2, 3, 4, 5, 6].map((line) => ({ path, line })),
    );
  });

  it('checks quantity fields on indexed rows without flagging boolean expressions', () => {
    const path = 'apps/web/src/modules/planning/rows.ts';
    const source = [
      'Number(rows[i].quantity);',
      'parseFloat(rows.at(0)?.scrapQuantity);',
      'Number(rows[i].quantity === rows[j].quantity);',
    ].join('\n');
    expect(lintErrors({ [path]: source }, 'plugin')).toEqual([
      { path, line: 1 },
      { path, line: 2 },
    ]);
  });

  it('rejects direct decimal conversions in web modules and allows comparisons and rates', () => {
    const path = 'apps/web/src/modules/planning/screens/orders/orders.tsx';
    const source = [
      'Number(order.quantity);',
      'parseFloat(operation.sendAheadQuantity);',
      'Number.parseFloat(goodQuantity);',
      'Number(quantity.trim());',
      'Number(stockQuantity(units));',
      'parseFloat(row.job.quantityText);',
      'Number(a.quantity > 0) - Number(b.quantity > 0);',
      'Number(quantity === other.quantity);',
      'Number(operation.piecesPerCycle);',
      'formatQuantity(job.quantity, unit, formats);',
      'Number(quantityCount);',
    ].join('\n');

    expect(
      lintErrors({ [path]: source, 'apps/web/test/orders.test.ts': source }, 'plugin'),
    ).toEqual([1, 2, 3, 4, 5, 6].map((line) => ({ path, line })));
  });
});

describe('SQL and command boundaries', () => {
  it('requires literals in SQL escape hatches, including every identifier segment', () => {
    const handler = 'apps/backend/src/modules/example/core/commands/save.ts';
    const sdk = 'packages/sdk/src/lists/query.ts';
    const source = `sql.raw<string>(fragment);
sql.lit(input.name);
sql.id('core', table, 'id');
sql.ref(\`article.\${field}\`);
sql.raw('a' + input + 'b');
sql.id('core', 'article');
sql.ref("article.id");
sql.lit(1);
sql.lit(false);
sql.raw('count(*)');
sql\`where id = \${id}\`;
sql.raw(\`count(*)\`);
sql.id(...segments);
sql.lit(null);`;
    expect(
      lintErrors(
        {
          [handler]: source,
          [sdk]: source,
          'apps/backend/src/db/query.ts': source,
          'apps/backend/src/modules/example/core/query.ts': 'sql.raw(input);',
        },
        'plugin',
      ),
    ).toEqual([
      ...[1, 2, 3, 4, 5, 13].map((line) => ({ path: handler, line })),
      { path: 'apps/backend/src/modules/example/core/query.ts', line: 1 },
      ...[1, 2, 3, 4, 5, 13].map((line) => ({ path: sdk, line })),
    ]);
  });

  it('keeps Kysely writes in module commands and allows reads in services', () => {
    const module = 'apps/backend/src/modules/example';
    const service = `${module}/core/order.service.ts`;
    const api = `${module}/api/order.ts`;
    const source = `tx.insertInto('orders').values(row);
context.tx.updateTable('orders').set(row);
db.deleteFrom('orders');
tx.mergeInto<'orders'>('orders');
db.selectFrom('orders').selectAll();`;
    expect(
      lintErrors(
        {
          [service]: source,
          [api]: source,
          [`${module}/core/commands/save.handler.ts`]: source,
          'packages/sdk/src/master-data/service.ts': source,
        },
        'plugin',
      ),
    ).toEqual([api, service].flatMap((path) => [1, 2, 3, 4].map((line) => ({ path, line }))));
  });

  it('flags typed and untyped SQL writes but permits locking reads and command writes', () => {
    const core = 'apps/backend/src/modules/example/core';
    const path = `${core}/placement.ts`;
    const source = `await sql\`insert into orders (id) values (\${id})\`.execute(tx);
sql<{ id: string }>\`UPDATE orders o SET name = \${name} returning id\`;
sql\`delete from orders where id = \${id}\`;
sql<Row>\`merge into orders using changes on orders.id = changes.id when matched then delete\`;
sql<Row>\`INSERT INTO orders default values returning id\`;
sql\`update orders set name = \${name}\`;
sql<Row>\`DELETE FROM orders returning id\`;
sql\`MERGE INTO orders using changes on true when matched then delete\`;
sql\`select id from orders for update\`;
sql<Row>\`select * from orders for update of orders skip locked\`;
other\`delete from orders\`;
sql\`
  update orders set status = \${status}\`.execute(tx);
sql\`/* archive */ DELETE FROM orders\`;
sql\`with ids as (select id from orders for update) update orders set active = false\`;
sql\`with removed as (delete from orders returning id) select id from removed\`;
sql\`with locked as (select id from orders for update) select id from locked\`;
sql\`select true as updated\`;`;
    expect(lintErrors({ [path]: source, [`${core}/commands/save.ts`]: source }, 'plugin')).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 12, 14, 15, 16].map((line) => ({ path, line })),
    );
  });
});

// Biome's stdin mode prints no diagnostics, so the sources go into a temporary folder under their
// repository paths, next to a copy of the root biome.json, and Biome lints that folder.
function processEnvErrors(sources: Record<string, string>): string[] {
  return lintErrors(sources, 'lint/style/noProcessEnv').map(({ path }) => path);
}

/** One error of a Biome rule: the file and the line it is on. */
interface LintError {
  readonly path: string;
  readonly line: number;
}

// The errors of one Biome rule in the sources, sorted by file and line.
function lintErrors(sources: Record<string, string>, rule: string): LintError[] {
  const dir = mkdtempSync(join(tmpdir(), 'northmes-biome-'));
  try {
    writeFileSync(join(dir, 'biome.json'), readText('biome.json'));
    mkdirSync(join(dir, 'lint'));
    for (const plugin of globSync('lint/*.grit', { cwd: root })) {
      writeFileSync(join(dir, plugin), readText(plugin));
    }
    for (const [path, source] of Object.entries(sources)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), source);
    }
    const result = spawnSync(
      process.execPath,
      [biomeBin, 'lint', '--reporter=rdjson', ...Object.keys(sources)],
      { cwd: dir, encoding: 'utf8' },
    );
    const report = JSON.parse(result.stdout) as RdjsonReport;

    return (report.diagnostics ?? [])
      .filter((d) => d.code?.value === rule && d.severity === 'ERROR')
      .map((d) => ({ path: d.location?.path ?? '', line: d.location?.range?.start?.line ?? 0 }))
      .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('tooling', () => {
  it('turbo.json caches build, typecheck and lint and defines no test task', () => {
    const tasks = readJson<TurboConfig>('turbo.json').tasks ?? {};

    for (const name of ['build', 'typecheck', 'lint']) {
      expect(tasks[name], name).toBeDefined();
      expect(tasks[name]?.cache, name).not.toBe(false);
    }
    expect(Object.keys(tasks).filter((name) => name.startsWith('test'))).toEqual([]);
  });

  it('the backend build emits source maps, and NORTHMES_SOURCEMAP reaches the build task and its cache key', () => {
    const backend = readJson<{ compilerOptions?: { sourceMap?: boolean } }>(
      'apps/backend/tsconfig.build.json',
    );

    expect(backend.compilerOptions?.sourceMap).toBe(true);
    expect(readJson<TurboConfig>('turbo.json').tasks?.build?.env).toContain('NORTHMES_SOURCEMAP');
  });

  it('turbo.json sets only keys that the installed turbo schema knows', () => {
    // turbo exits with "unknown key" on any other top-level key, so a pin and its config must agree.
    const schema = readJson<{ properties: Record<string, unknown> }>(
      'node_modules/turbo/schema.json',
    );
    const known = Object.keys(schema.properties);

    for (const key of Object.keys(readJson<TurboConfig>('turbo.json'))) {
      expect(known, key).toContain(key);
    }
  });

  it('E02-S01 turbo.json hashes the root biome.json and tsconfig.base.json into every task', () => {
    // Each package lints and typechecks with these root files, which lie outside every package, so
    // without them a changed rule replays a cached lint or typecheck result.
    expect(readJson<TurboConfig>('turbo.json').globalDependencies).toEqual(
      expect.arrayContaining(['biome.json', 'tsconfig.base.json']),
    );
  });

  it('biome.json is a Biome 2.5 root config with a11y recommended, noFocusedTests and noSkippedTests as errors, and the generated paths excluded', () => {
    const biome = readJson<BiomeConfig>('biome.json');
    const rules = biome.linter?.rules;

    expect(biome.root).toBe(true);
    expect(biome.linter?.enabled).toBe(true);
    // Biome 2.5 deprecates the boolean `recommended` field in favour of `preset`.
    expect(rules?.preset).toBe('recommended');
    expect(rules?.a11y?.preset).toBe('recommended');
    expect(rules?.suspicious?.noFocusedTests).toBe('error');
    expect(rules?.suspicious?.noSkippedTests).toBe('error');
    expect(biome.files?.includes).toEqual(
      expect.arrayContaining(['!docs/sources', '!**/node_modules', '!**/dist']),
    );
  });

  it('tsconfig.base.json uses strict TypeScript 6.0 settings and the @northmes/source custom condition', () => {
    const options = readJson<TsConfig>('tsconfig.base.json').compilerOptions;

    expect(options?.strict).toBe(true);
    expect(options?.customConditions).toEqual(['@northmes/source']);
    // TypeScript ignores customConditions unless the resolution mode is node16, nodenext or bundler.
    expect(options?.moduleResolution).toBe('nodenext');
  });

  it('E02-S01 tsconfig.base.json compiles Nest decorators with their metadata', () => {
    const options = readJson<TsConfig>('tsconfig.base.json').compilerOptions;

    // Nest reads constructor parameter types from design:paramtypes, which TypeScript emits only
    // for legacy decorators with emitDecoratorMetadata. useDefineForClassFields false keeps the
    // class field semantics those decorators assume.
    expect(options?.experimentalDecorators).toBe(true);
    expect(options?.emitDecoratorMetadata).toBe(true);
    expect(options?.useDefineForClassFields).toBe(false);
  });

  it('vitest.config.ts resolves the @northmes/source condition for client and server code', () => {
    const config = vitestConfig as VitestConfig;
    const unit = config.test?.projects?.find((project) => project.test?.name === 'unit');

    expect(config.resolve?.conditions).toEqual(expect.arrayContaining(['@northmes/source']));
    expect(config.ssr?.resolve?.conditions).toEqual(expect.arrayContaining(['@northmes/source']));
    // Vitest 5 lets an inline project inherit the root options by default; saying so keeps the
    // conditions in the unit project if that default changes.
    expect(unit?.extends).toBe(true);
  });

  it('E02-S02 vitest.config.ts resolves the @northmes/source condition for the global setup files', () => {
    const config = vitestConfig as VitestConfig;

    // Vitest imports global setup files in its __vitest__ environment, so without the condition
    // apps/backend's setup would load a stale dist/ build of the workspace packages.
    expect(config.environments?.__vitest__?.resolve?.conditions).toEqual(
      expect.arrayContaining(['@northmes/source']),
    );
  });

  it('E02-S01 Vitest gives transformed code the graphql copy that Node loads for dependencies', () => {
    // graphql 16 ships index.js (CommonJS, "main") and index.mjs ("module"). Nest and GraphQL Yoga
    // get index.js from Node, and a second copy breaks graphql's instanceof checks (ADR 0015).
    const nodeCopy = createRequire(import.meta.url)('graphql') as typeof import('graphql');

    expect(GraphQLSchema).toBe(nodeCopy.GraphQLSchema);
  });

  it('turbo is in the strict catalog and the root devDependencies take it from the catalog', () => {
    expect(readWorkspace().catalog?.turbo).toMatch(/^2\.\d+\.\d+$/);
    expect(readDevDependencies().turbo).toBe('catalog:');
  });

  it('@biomejs/biome is a Biome 2.5 catalog entry that the root devDependencies take from the catalog', () => {
    expect(readWorkspace().catalog?.['@biomejs/biome']).toMatch(/^2\.5\.\d+$/);
    expect(readDevDependencies()['@biomejs/biome']).toBe('catalog:');
  });

  it('@vitest/coverage-v8 is in the strict catalog at the vitest version', () => {
    // The provider declares a peer dependency on the exact vitest version, so the two catalog pins
    // move together.
    const catalog = readWorkspace().catalog ?? {};

    expect(catalog['@vitest/coverage-v8']).toBe(catalog.vitest);
    expect(readDevDependencies()['@vitest/coverage-v8']).toBe('catalog:');
  });

  it('E02-S03 dataloader 2.2 is in the strict catalog and packages/sdk takes it from the catalog', () => {
    const sdk = JSON.parse(readText('packages/sdk/package.json')) as {
      dependencies?: Record<string, string>;
    };

    expect(readWorkspace().catalog?.dataloader).toMatch(/^2\.2\.\d+$/);
    expect(sdk.dependencies?.dataloader).toBe('catalog:');
  });

  it('E04-S01 the UI, form and table libraries are exact catalog entries that apps/web takes from the catalog, the build-time ones as dev dependencies', () => {
    // ADR 0020 and the articles slice name these packages, and ADR 0094 makes UI SDK, which is in
    // beta and so pinned at an exact prerelease, the component base. The primitives and the rest of
    // the web import cn, which replaces clsx and tailwind-merge. culori and its types run the token contrast
    // test, so they are dev dependencies.
    const dependencies = [
      '@fontsource/ibm-plex-mono',
      '@fontsource/ibm-plex-sans',
      '@hookform/resolvers',
      '@tailwindcss/vite',
      '@tanstack/react-table',
      '@ui-sdk/core',
      '@ui-sdk/react',
      'class-variance-authority',
      'cn',
      'lucide-react',
      'react-hook-form',
      'tailwindcss',
      'uuid',
    ];
    const devDependencies = ['@types/culori', 'culori'];
    const catalog = readWorkspace().catalog ?? {};
    const web = readJson<PackageJson>('apps/web/package.json');

    for (const name of [...dependencies, ...devDependencies]) {
      const pin = name.startsWith('@ui-sdk/') ? exactPrerelease : exactVersion;

      expect(catalog[name], `catalog ${name}`).toMatch(pin);
    }
    for (const name of dependencies) {
      expect(web.dependencies?.[name], `apps/web dependencies ${name}`).toBe('catalog:');
      expect(web.devDependencies?.[name], `apps/web devDependencies ${name}`).toBeUndefined();
    }
    for (const name of devDependencies) {
      expect(web.devDependencies?.[name], `apps/web devDependencies ${name}`).toBe('catalog:');
      expect(web.dependencies?.[name], `apps/web dependencies ${name}`).toBeUndefined();
    }
    for (const name of ['clsx', 'tailwind-merge']) {
      expect(catalog[name], `catalog ${name}`).toBeUndefined();
      expect(web.dependencies?.[name], `apps/web dependencies ${name}`).toBeUndefined();
    }
    // TanStack Table v9 is the version the project skill and ADR 0020 describe.
    expect(catalog['@tanstack/react-table']).toMatch(/^9\.\d+\.\d+$/);
  });

  it('ADR0094 no package.json and no catalog entry names Base UI, Radix or the shadcn CLI, and apps/web has no components.json', () => {
    // UI SDK replaced shadcn on Base UI (ADR 0094, migration step 4), so neither returns unseen.
    const removed = (name: string) =>
      name === 'shadcn' ||
      name === 'radix-ui' ||
      name.startsWith('@base-ui/') ||
      name.startsWith('@base-ui-components/') ||
      name.startsWith('@radix-ui/');
    const manifests = [
      'package.json',
      ...['apps', 'packages', 'modules', 'examples']
        .flatMap((dir) => globSync(`${dir}/**/package.json`, { cwd: root }))
        .filter((path) => !path.split('/').includes('node_modules')),
    ];

    for (const path of manifests) {
      const manifest = readJson<PackageJson>(path);
      const names = Object.keys({
        ...manifest.dependencies,
        ...manifest.devDependencies,
        ...manifest.peerDependencies,
        ...manifest.optionalDependencies,
      });

      expect(names.filter(removed), path).toEqual([]);
    }
    expect(Object.keys(readWorkspace().catalog ?? {}).filter(removed), 'catalog').toEqual([]);
    expect(existsSync(`${root}apps/web/components.json`), 'apps/web/components.json').toBe(false);
  });

  it('GraphQL Code Generator and the typed document plugins are exact catalog entries that apps/web takes as dev dependencies', () => {
    // Apollo Client 4 recommends typescript-operations with typed-document-node over the client
    // preset, which adds runtime code. typescript-operations 6 emits the input and enum types it
    // uses, so the typescript plugin is not needed.
    const devDependencies = [
      '@graphql-codegen/cli',
      '@graphql-codegen/typed-document-node',
      '@graphql-codegen/typescript-operations',
    ];
    const catalog = readWorkspace().catalog ?? {};
    const web = readJson<PackageJson>('apps/web/package.json');

    for (const name of devDependencies) {
      expect(catalog[name], `catalog ${name}`).toMatch(exactVersion);
      expect(web.devDependencies?.[name], `apps/web devDependencies ${name}`).toBe('catalog:');
      expect(web.dependencies?.[name], `apps/web dependencies ${name}`).toBeUndefined();
    }
    expect(catalog['@graphql-codegen/typescript']).toBeUndefined();
    expect(web.devDependencies?.['@graphql-codegen/typescript']).toBeUndefined();
  });

  it('E05-S05 better-auth and its api-key and oauth-provider plugins are pinned exactly at one 1.7 version that apps/backend takes from the catalog', () => {
    // ADR 0010 pins Better Auth 1.7.x exactly. GHSA-965c-763c-88jm and GHSA-r4xp-prcw-77qf
    // (published 2026-10-27) are fixed from 1.7.7, so the pin is 1.7.7 or later. The api-key
    // plugin ships in its own package since 1.5, and the OAuth 2.1 provider since 1.7.0 removed
    // the in-core oidcProvider; each must match better-auth's version. Username, organization,
    // admin, jwt and bearer ship inside it.
    const plugins = ['@better-auth/api-key', '@better-auth/oauth-provider'];
    const catalog = readWorkspace().catalog ?? {};
    const backend = readJson<PackageJson>('apps/backend/package.json');
    const version = catalog['better-auth'] ?? '';
    const patch = Number(/^1\.7\.(\d+)$/.exec(version)?.[1]);

    expect(version).toMatch(/^1\.7\.\d+$/);
    expect(patch, `${version} is 1.7.7 or later`).toBeGreaterThanOrEqual(7);
    for (const name of plugins) {
      expect(catalog[name], `catalog ${name}`).toBe(version);
    }
    for (const name of ['better-auth', ...plugins]) {
      expect(backend.dependencies?.[name], `apps/backend dependencies ${name}`).toBe('catalog:');
    }
  });

  it('E05-S05 pnpm-lock.yaml holds one copy each of better-auth, @better-auth/core, its plugin packages, better-call and kysely, and no @better-auth/cli', () => {
    // The api-key and oauth-provider plugins and the Kysely adapter register against
    // @better-auth/core and better-call, and Better Auth's Kysely adapter shares the kysely copy
    // that the backend queries with. ADR 0040 lists @better-auth/cli as never installed.
    for (const name of [
      'better-auth',
      '@better-auth/core',
      '@better-auth/api-key',
      '@better-auth/oauth-provider',
      'better-call',
      'kysely',
    ]) {
      expect(resolutions(name), name).toHaveLength(1);
    }
    expect(resolutions('@better-auth/cli')).toEqual([]);
  });

  it('@nestjs/swagger 12 is pinned exactly and apps/backend takes it from the catalog', () => {
    // ADR 0064 builds the public API's OpenAPI 3.1 document with @nestjs/swagger 12 and its Standard
    // Schema converter.
    const catalog = readWorkspace().catalog ?? {};
    const backend = readJson<PackageJson>('apps/backend/package.json');

    expect(catalog['@nestjs/swagger']).toMatch(/^12\.\d+\.\d+$/);
    expect(backend.dependencies?.['@nestjs/swagger']).toBe('catalog:');
  });

  it('pnpm-lock.yaml holds one @nestjs/swagger copy, and the install runs no @scarf/scarf script', () => {
    // swagger-ui-dist, a dependency of @nestjs/swagger, pulls @scarf/scarf, whose postinstall script
    // reports the install to a third party, so allowBuilds turns it off.
    const workspace = parse(readText('pnpm-workspace.yaml')) as WorkspaceConfig & {
      allowBuilds?: Record<string, boolean>;
    };

    expect(resolutions('@nestjs/swagger')).toHaveLength(1);
    expect(workspace.allowBuilds?.['@scarf/scarf']).toBe(false);
  });

  it('zod-openapi 6 is pinned exactly and apps/backend takes it from the catalog', () => {
    // ADR 0064 passes a converter built on zod-openapi to the Standard Schema hook of
    // @nestjs/swagger 12, because Nest's own converter emits OpenAPI 3.0. zod-openapi 6 takes zod
    // ^4 as a peer.
    const catalog = readWorkspace().catalog ?? {};
    const backend = readJson<PackageJson>('apps/backend/package.json');

    expect(catalog['zod-openapi']).toMatch(/^6\.\d+\.\d+$/);
    expect(backend.dependencies?.['zod-openapi']).toBe('catalog:');
  });

  it('pnpm-lock.yaml holds one zod-openapi copy, resolved against the catalog zod', () => {
    // zod-openapi reads the schemas that the contracts build with the catalog zod.
    const catalog = readWorkspace().catalog ?? {};

    expect(resolutions('zod-openapi')).toEqual([
      `zod-openapi@${catalog['zod-openapi']}(zod@${catalog.zod})`,
    ]);
  });

  it('E12-S04 @modelcontextprotocol/server and @modelcontextprotocol/client are pinned exactly at one 2.x version past the advised ranges, the server a dependency and the client a dev dependency of apps/backend', () => {
    // ADR 0034 builds /mcp on the official SDK v2 and tests it with its client. GHSA-jm63-cq47-j5jp
    // and GHSA-46jr-4wx8-v453 cover 2.0.0 to 2.2.0, so the pin is later than 2.2.0. The GHSA-46jr
    // limit is the McpServer option maxToolInputElements, off by default, so /mcp has to set it.
    // Both packages pin the same @modelcontextprotocol/core, so they move together.
    const catalog = readWorkspace().catalog ?? {};
    const backend = readJson<PackageJson>('apps/backend/package.json');
    const version = catalog['@modelcontextprotocol/server'] ?? '';
    const [major, minor, patch] = version.split('.').map(Number);

    expect(version).toMatch(exactVersion);
    expect(major).toBe(2);
    expect((minor ?? 0) > 2 || (minor === 2 && (patch ?? 0) > 0), `${version} is past 2.2.0`).toBe(
      true,
    );
    expect(catalog['@modelcontextprotocol/client']).toBe(version);
    expect(backend.dependencies?.['@modelcontextprotocol/server']).toBe('catalog:');
    expect(backend.devDependencies?.['@modelcontextprotocol/client']).toBe('catalog:');
    expect(backend.dependencies?.['@modelcontextprotocol/client']).toBeUndefined();
  });

  it('E12-S04 pnpm-lock.yaml holds one copy each of the MCP SDK v2 packages, on the catalog zod, and no workspace package takes the v1 @modelcontextprotocol/sdk', () => {
    // The v2 packages validate tool schemas with zod 4, so they must share the copy that the
    // contracts define schemas with.
    const lockfile = parse(readText('pnpm-lock.yaml')) as {
      importers?: Record<string, PackageJson>;
      snapshots?: Record<string, { dependencies?: Record<string, string> } | undefined>;
    };
    const zod = readWorkspace().catalog?.zod;

    for (const name of [
      '@modelcontextprotocol/server',
      '@modelcontextprotocol/client',
      '@modelcontextprotocol/core',
    ]) {
      const keys = resolutions(name);
      expect(keys, name).toHaveLength(1);
      expect(lockfile.snapshots?.[keys[0] ?? '']?.dependencies?.zod, `${name} zod`).toBe(zod);
    }
    for (const [importer, manifest] of Object.entries(lockfile.importers ?? {})) {
      expect(manifest.dependencies?.['@modelcontextprotocol/sdk'], importer).toBeUndefined();
      expect(manifest.devDependencies?.['@modelcontextprotocol/sdk'], importer).toBeUndefined();
    }
  });

  it('E04-S01 the IBM Plex font packages (OFL-1.1) are dependencies of apps/web only', () => {
    // The fonts ship in the web bundle. A package listing them would carry OFL-1.1 files into an
    // MIT package (ADR 0040).
    const manifests = ['apps', 'packages', 'modules', 'examples']
      .flatMap((dir) => globSync(`${dir}/**/package.json`, { cwd: root }))
      .filter((path) => !path.split('/').includes('node_modules'));
    const listing = manifests.filter((path) => {
      const manifest = readJson<PackageJson>(path);
      const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });

      return names.some((name) => name.startsWith('@fontsource/ibm-plex-'));
    });

    expect(listing).toEqual(['apps/web/package.json']);
  });

  it('E02-S01 style/noProcessEnv fails in apps/backend/src, modules/planning/domain/src and packages/contracts/src and passes in packages/sdk/src/config, tests, scripts and vitest.config.ts', () => {
    const read = 'export const port = process.env.PORT;\n';
    const failing = [
      'apps/backend/src/main.ts',
      'modules/planning/domain/src/index.ts',
      'packages/contracts/src/index.ts',
    ];
    const passing = [
      'packages/sdk/src/config/load-env.ts',
      'apps/backend/src/main.test.ts',
      'apps/backend/test/global-setup.ts',
      'scripts/stack/dev.mjs',
      'vitest.config.ts',
      'playwright.config.ts',
    ];
    const sources = Object.fromEntries([...failing, ...passing].map((path) => [path, read]));

    expect(processEnvErrors(sources)).toEqual([...failing].sort());
  });

  it("E02-S01 style/noRestrictedImports fails when a module's core/ imports @nestjs/graphql or one of its subpaths, and passes in its api/ and outside modules", () => {
    const graphql = [
      "import { Field } from '@nestjs/graphql';",
      "import { TypeMetadataStorage } from '@nestjs/graphql/dist/schema-builder/storages/type-metadata.storage.js';",
      'export { Field, TypeMetadataStorage };',
      '',
    ].join('\n');
    const failing = [
      'apps/backend/src/modules/quality/core/inspection.service.ts',
      'apps/backend/src/modules/quality/core/commands/record-inspection.handler.ts',
    ];
    const passing = [
      'apps/backend/src/modules/quality/api/inspection/types/inspection.type.ts',
      'apps/backend/src/graphql/root-fields.ts',
    ];
    const sources = Object.fromEntries([...failing, ...passing].map((path) => [path, graphql]));

    expect(lintErrors(sources, 'lint/style/noRestrictedImports')).toEqual(
      failing.sort().flatMap((path) => [1, 2].map((line) => ({ path, line }))),
    );
  });

  it("E02-S01 style/noRestrictedImports fails when a module's api/ imports the database or a subpath of its packages, and passes in its core/ and infrastructure/", () => {
    const database = [
      "import { DATABASE } from '@northmes/sdk/data';",
      "import type { Transaction } from 'kysely';",
      "import { Pool } from 'pg';",
      "import type { QualityDatabase } from '../../../infrastructure/database.ts';",
      "import { DatabaseModule } from '../../../../../db/database.module.ts';",
      "import { sql } from 'kysely/helpers/postgres';",
      "import { types } from 'pg/lib/index.js';",
      'export type { QualityDatabase, Transaction };',
      'export { DATABASE, DatabaseModule, Pool, sql, types };',
      '',
    ].join('\n');
    const failing =
      'apps/backend/src/modules/quality/api/inspection/queries/inspection.query.resolver.ts';
    const passing = [
      'apps/backend/src/modules/quality/core/commands/inspection.service.ts',
      'apps/backend/src/modules/quality/infrastructure/clients/lims.client.ts',
    ];
    const sources = Object.fromEntries([failing, ...passing].map((path) => [path, database]));

    expect(lintErrors(sources, 'lint/style/noRestrictedImports')).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((line) => ({ path: failing, line })),
    );
  });

  it('ADR0094 style/noRestrictedImports fails on UI SDK imports everywhere outside the web primitives and use-render.ts, and on Base UI, its old @base-ui-components scope and Radix imports everywhere', () => {
    const kits = [
      "import { Separator } from '@ui-sdk/react/separator';",
      "import { defineStyles } from '@ui-sdk/core';",
      "import { Dialog } from '@base-ui/react/dialog';",
      "import { useRender } from '@base-ui/react';",
      "import { Menu } from '@base-ui-components/react/menu';",
      "import { Dialog as RadixDialog } from 'radix-ui';",
      "import * as Popover from '@radix-ui/react-popover';",
      'export { Dialog, defineStyles, Menu, Popover, RadixDialog, Separator, useRender };',
      '',
    ].join('\n');
    // The folders with an override of their own sit in the list too, so an override that sets
    // noRestrictedImports for its own imports cannot drop this rule there.
    const failing = [
      'apps/web/src/modules/planning/screens/release-orders/release-orders.tsx',
      'apps/web/src/modules/planning/screens/gantt/gantt-block.tsx',
      'apps/web/src/ui/components/data-table/data-table.tsx',
      'apps/web/src/ui/lib/part-element.tsx',
      'apps/web/src/shell/app-shell.tsx',
      'apps/web/test/ui/dialog.test.tsx',
      'packages/web-sdk/src/index.ts',
      'modules/planning/domain/src/index.ts',
      'apps/backend/src/modules/quality/core/inspection.service.ts',
      'apps/backend/src/modules/quality/api/inspection/inspection.resolver.ts',
    ];
    const passing = ['apps/web/src/ui/primitives/dialog.tsx', 'apps/web/src/ui/lib/use-render.ts'];
    const sources = Object.fromEntries([...failing, ...passing].map((path) => [path, kits]));

    expect(lintErrors(sources, 'lint/style/noRestrictedImports')).toEqual(
      [
        ...failing.flatMap((path) => [1, 2, 3, 4, 5, 6, 7].map((line) => ({ path, line }))),
        ...passing.flatMap((path) => [3, 4, 5, 6, 7].map((line) => ({ path, line }))),
      ].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
    );
  });

  // CODEOWNERS requires the maintainer to review changes to this exemption (ADR 0099).
  it('ADR0094 style/noRestrictedImports is an error with the Base UI and Radix group in the root config and in every override that sets it, so no override drops them', () => {
    interface Rule {
      level?: string;
      options?: { patterns?: { group?: string[] }[] };
    }
    interface Linter {
      linter?: { rules?: { style?: { noRestrictedImports?: Rule | string } } };
    }
    const biome = readJson<Linter & { overrides?: (Linter & { includes?: string[] })[] }>(
      'biome.json',
    );
    const banned = [
      '@base-ui/**',
      '@base-ui-components/**',
      'radix-ui',
      'radix-ui/**',
      '@radix-ui/**',
    ];
    const configs = [
      { includes: ['(root)'], rule: biome.linter?.rules?.style?.noRestrictedImports },
      ...(biome.overrides ?? []).map((override) => ({
        includes: override.includes,
        rule: override.linter?.rules?.style?.noRestrictedImports,
      })),
    ].filter(({ rule }) => rule !== undefined);
    const weak = configs
      .filter(({ rule }) => {
        if (typeof rule === 'string' || rule?.level !== 'error') {
          return true;
        }
        const groups = (rule.options?.patterns ?? []).map(({ group }) => group ?? []);
        return !groups.some((group) => banned.every((name) => group.includes(name)));
      })
      .map(({ includes }) => includes);

    expect(configs.length).toBeGreaterThan(1);
    expect(weak).toEqual([]);
    // Pin every exception, including overrides that still ban the retired packages.
    const exceptions = configs.flatMap(({ includes, rule }) => {
      if (typeof rule === 'string') return [];
      const sdk = (rule?.options?.patterns ?? [])
        .flatMap(({ group }) => group ?? [])
        .filter((name) => name.includes('@ui-sdk') || name.startsWith('!'));
      return sdk.length === 1 && sdk[0] === '@ui-sdk/**' ? [] : [{ includes, sdk }];
    });
    expect(exceptions).toEqual([
      { includes: ['apps/web/test/**'], sdk: ['@ui-sdk/**', '!@ui-sdk/core/testing'] },
      { includes: ['apps/web/src/ui/primitives/**', 'apps/web/src/ui/lib/use-render.ts'], sdk: [] },
    ]);
  });

  it("ADR0094 style/noRestrictedImports lets the web tests import UI SDK's testing kit, @ui-sdk/core/testing, and nothing else of UI SDK", () => {
    const source = [
      "import { checkPattern } from '@ui-sdk/core/testing';",
      "import { mount } from '@ui-sdk/core/testing/mount';",
      "import { Separator } from '@ui-sdk/react/separator';",
      "import { defineStyles } from '@ui-sdk/core';",
      'export { checkPattern, defineStyles, mount, Separator };',
      '',
    ].join('\n');
    const test = 'apps/web/test/ui/separator.test.tsx';
    const screen = 'apps/web/src/modules/planning/screens/orders/orders.tsx';

    expect(
      lintErrors({ [test]: source, [screen]: source }, 'lint/style/noRestrictedImports'),
    ).toEqual(
      [
        ...[2, 3, 4].map((line) => ({ path: test, line })),
        ...[1, 2, 3, 4].map((line) => ({ path: screen, line })),
      ].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
    );
  });

  it('E02-S01 pnpm-lock.yaml holds one @nestjs/core and one @nestjs/graphql resolution', () => {
    // A snapshot key is a version plus the peers it resolved with, and each key installs its own
    // copy. Two keys for one package mean two copies, and Nest's module and GraphQL type registries
    // stop matching across them.
    expect(resolutions('@nestjs/core')).toHaveLength(1);
    expect(resolutions('@nestjs/graphql')).toHaveLength(1);
  });

  it('E02-S01 pnpm-lock.yaml holds one @apollo/client and one graphql-ws resolution', () => {
    // When one importer resolves graphql-ws with another optional ws peer, its @apollo/client gets
    // a second snapshot and a second copy on disk.
    expect(resolutions('@apollo/client')).toHaveLength(1);
    expect(resolutions('graphql-ws')).toHaveLength(1);
  });

  it('pnpm-lock.yaml holds no Module Federation package', () => {
    // The web is one static app built by Vite, so no package loads or builds remotes.
    const keys = Object.keys((parse(readText('pnpm-lock.yaml')) as Lockfile).snapshots ?? {});

    expect(keys.filter((key) => key.startsWith('@module-federation/'))).toEqual([]);
  });
});
