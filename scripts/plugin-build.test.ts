// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isHostProvided } from '@northmes/sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPlugin, main } from './plugin-build.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const exampleValidator = join(repositoryRoot, 'examples/plugin-validator');

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/**
 * Copies the example validator into root, laid out as in the repository with its node_modules
 * linked, and returns the copy's folder. A build of the copy writes a dist/ that nothing else
 * writes: bootBuilt runs pnpm plugin:build example-validator in the same test run, which empties
 * the example's own dist/.
 */
function copyOfExampleValidator(root: string): string {
  const copy = join(root, 'examples/plugin-validator');
  cpSync(join(repositoryRoot, 'tsconfig.base.json'), join(root, 'tsconfig.base.json'));
  for (const part of ['package.json', 'tsconfig.json', 'src']) {
    cpSync(join(exampleValidator, part), join(copy, part), { recursive: true });
  }
  symlinkSync(join(exampleValidator, 'node_modules'), join(copy, 'node_modules'));
  return copy;
}

describe('buildPlugin', () => {
  let outDir: string;
  let copyRoot: string;

  beforeEach(() => {
    outDir = mkdtempSync(join(tmpdir(), 'plugin-build-'));
    copyRoot = mkdtempSync(join(tmpdir(), 'plugin-build-copy-'));
  });

  afterEach(() => {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(copyRoot, { recursive: true, force: true });
  });

  it('E02-S04 plugin:build keeps every HOST_PROVIDED import external and bundles ms', async () => {
    const example = copyOfExampleValidator(copyRoot);

    const { files, imports } = await buildPlugin(example, outDir);

    expect(files).toEqual(['dist/manifest.js', 'dist/server.js']);
    // The manifest imports defineModule and the server part imports Nest; both stay imports, and
    // ms, which the server part also imports, is not left as one.
    expect(imports).toEqual({
      'dist/manifest.js': ['@northmes/sdk'],
      'dist/server.js': ['@nestjs/common'],
    });
    for (const specifier of Object.values(imports).flat()) {
      expect(isHostProvided(specifier), specifier).toBe(true);
    }
    // ms throws this message for a value it cannot parse, so its code is inside the bundle.
    expect(readFileSync(join(example, 'dist/server.js'), 'utf8')).toContain(
      'val is not a non-empty string or a valid number',
    );
  });
});

describe('pnpm plugin:build', () => {
  let root: string;
  const lines: string[] = [];
  const errors: string[] = [];
  const io = () => ({
    log: (line: string) => lines.push(line),
    error: (line: string) => errors.push(line),
    root,
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'plugin-build-root-'));
    lines.length = 0;
    errors.length = 0;
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('E02-S04 plugin:build copies the package and its migrations to plugins/<id>/', async () => {
    // A plugin that imports only host-provided packages, so it builds outside the workspace.
    const plugin = join(root, 'examples/plugin-labels');
    const packageJson = `${JSON.stringify({ name: '@northmes/example-labels', version: '0.0.0', type: 'module' })}\n`;
    const migration = 'create table example_labels.label (id uuid primary key);\n';
    write(join(plugin, 'package.json'), packageJson);
    write(
      join(plugin, 'src/manifest.ts'),
      "import { defineModule } from '@northmes/sdk';\nexport default defineModule({ id: 'example-labels', version: '0.0.0', northmes: '>=0.0.0-0 <1.0.0-0', server: () => import('./server.ts') });\n",
    );
    write(join(plugin, 'src/server.ts'), 'export default class ExampleLabelsModule {}\n');
    write(join(plugin, 'migrations/20261008120000_label.sql'), migration);
    // A file an earlier build left, which the new build does not write.
    write(join(root, 'plugins/example-labels/dist/old.js'), '');
    // A web part an earlier build left, from a src/web.tsx the plugin no longer has.
    write(join(plugin, 'web/entry.js'), '');

    const exitCode = await main(['example-labels'], io());

    const installed = join(root, 'plugins/example-labels');
    expect(exitCode).toBe(0);
    expect(readdirSync(installed, { recursive: true }).sort()).toEqual([
      'dist',
      'dist/manifest.js',
      'dist/server.js',
      'migrations',
      'migrations/20261008120000_label.sql',
      'package.json',
    ]);
    expect(readFileSync(join(installed, 'package.json'), 'utf8')).toBe(packageJson);
    expect(readFileSync(join(installed, 'migrations/20261008120000_label.sql'), 'utf8')).toBe(
      migration,
    );
    expect(readFileSync(join(installed, 'dist/server.js'), 'utf8')).toContain(
      'ExampleLabelsModule',
    );
    expect(lines).toEqual(['Built examples/plugin-labels into plugins/example-labels']);
    expect(errors).toEqual([]);
  });

  /** A plugin with a server part and the web part `web`, as pnpm plugin:build finds it. */
  function pluginWithWebPart(web: Record<string, string>): string {
    const plugin = join(root, 'examples/plugin-hello');
    write(
      join(plugin, 'package.json'),
      `${JSON.stringify({ name: '@northmes/example-hello', version: '0.0.0', type: 'module' })}\n`,
    );
    write(
      join(plugin, 'src/manifest.ts'),
      "import { defineModule } from '@northmes/sdk';\nexport default defineModule({ id: 'example-hello', version: '0.0.0', northmes: '>=0.0.0-0 <1.0.0-0', server: () => import('./server.ts') });\n",
    );
    write(join(plugin, 'src/server.ts'), 'export default class ExampleHelloModule {}\n');
    for (const [file, text] of Object.entries(web)) write(join(plugin, 'src', file), text);
    return plugin;
  }

  it('ADR 0075 plugin:build builds src/web.tsx into web/entry.js, leaving only the shared web specifiers as imports', async () => {
    pluginWithWebPart({
      'web.tsx': [
        "import { defineWebModule } from '@northmes/web-sdk';",
        "import { usePresentation } from '@northmes/ui';",
        "import { useState } from 'react';",
        "import { greeting } from './greeting.ts';",
        'function Hello() {',
        '  const [count] = useState(0);',
        '  return <p>{greeting} {count} {usePresentation().dateFormat}</p>;',
        '}',
        "export default defineWebModule({ id: 'example-hello', version: '0.0.0', routes: () => Hello as never });",
        '',
      ].join('\n'),
      'greeting.ts': "export const greeting = 'Hello from a plugin';\n",
    });

    const exitCode = await main(['example-hello'], io());

    const installed = join(root, 'plugins/example-hello');
    expect(errors).toEqual([]);
    expect(exitCode).toBe(0);
    expect(readdirSync(join(installed, 'web'))).toEqual(['entry.js']);
    const entry = readFileSync(join(installed, 'web/entry.js'), 'utf8');
    // The local module is bundled, and JSX compiles to the automatic runtime the host shares.
    expect(entry).toContain('Hello from a plugin');
    expect(entry).toMatch(/from ["']react\/jsx-runtime["']/);
    expect(entry).toMatch(/from ["']react["']/);
    expect(entry).toMatch(/from ["']@northmes\/web-sdk["']/);
    expect(entry).toMatch(/from ["']@northmes\/ui["']/);
  });

  it('ADR 0075 plugin:build builds a plugin with screens only, which has no src/server.ts', async () => {
    const plugin = pluginWithWebPart({
      'web.tsx':
        "import { defineWebModule } from '@northmes/web-sdk';\nexport default defineWebModule({ id: 'example-hello', version: '0.0.0', routes: (route) => route });\n",
    });
    rmSync(join(plugin, 'src/server.ts'));
    write(
      join(plugin, 'src/manifest.ts'),
      "import { defineModule } from '@northmes/sdk';\nexport default defineModule({ id: 'example-hello', version: '0.0.0', northmes: '>=0.0.0-0 <1.0.0-0', web: { label: 'Hello', order: 90 } });\n",
    );

    const exitCode = await main(['example-hello'], io());

    expect(errors).toEqual([]);
    expect(exitCode).toBe(0);
    expect(readdirSync(join(root, 'plugins/example-hello'), { recursive: true }).sort()).toEqual([
      'dist',
      'dist/manifest.js',
      'package.json',
      'web',
      'web/entry.js',
    ]);
  });

  it('ADR 0075 plugin:build refuses a web part that imports a package the host does not share, and installs nothing', async () => {
    pluginWithWebPart({
      'web.tsx': "import { createRoot } from 'react-dom/client';\nexport default createRoot;\n",
    });

    const exitCode = await main(['example-hello'], io());

    expect(exitCode).toBe(1);
    expect(errors).toEqual([
      'web/entry.js imports react-dom/client, which the host does not share. Import only react, react-dom, react/jsx-runtime, @tanstack/react-router, @apollo/client, @apollo/client/react, @northmes/web-sdk or @northmes/ui, or bundle the package',
    ]);
    expect(readdirSync(root)).toEqual(['examples']);
  });

  it('E02-S04 pnpm plugin:build without an id or with an id no package under examples/ has exits 1 and writes nothing', async () => {
    write(
      join(root, 'examples/plugin-labels/package.json'),
      '{ "name": "@northmes/example-labels" }',
    );

    const exitCodes = [await main([], io()), await main(['example-label'], io())];

    expect(exitCodes).toEqual([1, 1]);
    expect(errors).toEqual([
      'Usage: pnpm plugin:build <id>',
      'No package under examples/ is named example-label',
    ]);
    expect(readdirSync(root)).toEqual(['examples']);
  });
});
