// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scan, trackedModuleFiles } from '../../scripts/lint/module-boundaries.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

// A finding as a failing test prints it: the file, the line and the import.
function describeFinding({
  path,
  line,
  imported,
}: {
  path: string;
  line: number;
  imported: string;
}) {
  return `${path}:${line} imports ${imported}`;
}

describe('module-boundaries', () => {
  it('ADR 0070 checks brace alternatives in source globs and permits web build reads', () => {
    const path = 'apps/backend/src/main.ts';
    const text = [
      "globSync('../../{backend,web}/src/**/*.ts', { cwd: import.meta.dirname });",
      "globSync('../../{backend,web}/dist/**/*');",
      "globSync('../../{backend,web}/{dist,src}/**/*.{js,ts}');",
      "globSync('../../{backend,docs}/src/**/*.ts');",
      "globSync('../../{backend,we{b,bs}}/src/**/*.ts');",
    ].join('\n');
    expect(scan([{ path, text }]).map(describeFinding)).toEqual([
      `${path}:1 imports ../../{backend,web}/src/**/*.ts`,
      `${path}:3 imports ../../{backend,web}/{dist,src}/**/*.{js,ts}`,
      `${path}:5 imports ../../{backend,we{b,bs}}/src/**/*.ts`,
    ]);
  });

  it('ADR 0070 resolves source paths after an interpolated module directory', () => {
    const path = 'apps/backend/src/main.ts';
    const text = [
      `import(\`\${import.meta.dirname}/../../web/src/main.ts\`);`,
      `import(\`\${import.meta.dirname}/web/local.ts\`);`,
      `readFileSync(\`\${import.meta.dirname}/../../web/dist/index.html\`);`,
    ].join('\n');
    expect(scan([{ path, text }]).map(describeFinding)).toEqual([
      `${path}:1 imports ../../web/src/main.ts`,
    ]);
  });

  it('ADR 0070 rejects imports of joined web build paths while allowing static reads', () => {
    const path = 'apps/backend/src/main.ts';
    const text = [
      "import(join(import.meta.dirname, '../../web/dist/app.js'));",
      "require(path.resolve(import.meta.dirname, '..', '..', 'web', 'dist', 'app.js'));",
      "readFileSync(join(import.meta.dirname, '../../web/dist/app.js'));",
    ].join('\n');
    expect(scan([{ path, text }]).map(describeFinding)).toEqual([
      `${path}:1 imports ../../web/dist/app.js`,
      `${path}:2 imports ../../web/dist/app.js`,
    ]);
  });

  it('ADR 0070 allows serving the web build but rejects importing it or reading web sources by path', () => {
    const path = 'apps/backend/src/web/static.ts';
    const text = [
      "join(import.meta.dirname, '..', '..', '..', 'web', 'dist');",
      "resolve(import.meta.dirname, '..', '..', '..', 'web', 'src');",
      "path.join(root, 'apps', 'web', 'src', 'main.ts');",
      "import '../../../web/dist/app.js';",
      "import '../../../web/src/modules/core/public-api.ts';",
    ].join('\n');
    expect(scan([{ path, text }]).map(describeFinding)).toEqual([
      `${path}:2 imports ../../../web/src`,
      `${path}:3 imports apps/web/src/main.ts`,
      `${path}:4 imports ../../../web/dist/app.js`,
      `${path}:5 imports ../../../web/src/modules/core/public-api.ts`,
    ]);
  });

  it('ADR 0070 keeps each app out of the other app, including tests and source reads', () => {
    const web = 'apps/web/src/page.tsx';
    const backend = 'apps/backend/test/graphql/request.ts';
    const findings = scan([
      {
        path: web,
        text: [
          "import type { Host } from '@northmes/backend/testing';",
          "export * from '../../backend/src/modules/core/public-api.ts';",
          'const load = () => import(`../../backend/src/main.ts`);',
          "type App = import('@northmes/backend').App;",
          "import '@northmes/web-sdk';",
          "import './backend/src/local.ts';",
          '// See apps/backend/src/main.ts',
        ].join('\n'),
      },
      {
        path: backend,
        text: [
          "import '@northmes/web';",
          "require('@northmes/web/ui');",
          "new URL('../../../web/src/', import.meta.url);",
          "readFileSync('apps/web/src/main.ts');",
          "new URL('../../../web/dist/', import.meta.url);",
          "import '@northmes/web-sdk/ui';",
          "import '../../src/web/static-mounts.ts';",
          "import '@northmes/backend/testing';",
        ].join('\n'),
      },
    ]);
    expect(findings.map(describeFinding)).toEqual([
      `${web}:1 imports @northmes/backend/testing`,
      `${web}:2 imports ../../backend/src/modules/core/public-api.ts`,
      `${web}:3 imports ../../backend/src/main.ts`,
      `${web}:4 imports @northmes/backend`,
      `${backend}:1 imports @northmes/web`,
      `${backend}:2 imports @northmes/web/ui`,
      `${backend}:3 imports ../../../web/src/`,
      `${backend}:4 imports apps/web/src/main.ts`,
    ]);
  });

  it('ADR 0070 rejects cross-app dependencies, including workspace aliases and links', () => {
    expect(
      scan([
        {
          path: 'apps/backend/package.json',
          text: JSON.stringify({
            dependencies: { '@northmes/web': 'workspace:*', '@northmes/web-sdk': 'workspace:*' },
            optionalDependencies: { ui: 'link:../web' },
          }),
        },
        {
          path: 'apps/web/package.json',
          text: JSON.stringify({
            devDependencies: { server: 'workspace:@northmes/backend@*' },
            peerDependencies: { '@northmes/backend': '*' },
          }),
        },
      ]).map(describeFinding),
    ).toEqual([
      'apps/backend/package.json:1 imports @northmes/web',
      'apps/backend/package.json:1 imports link:../web',
      'apps/web/package.json:1 imports workspace:@northmes/backend@*',
      'apps/web/package.json:1 imports @northmes/backend',
    ]);
  });

  it("E02-S05 a module file that imports another module's internals fails naming the file, the line and the import", () => {
    const findings = scan([
      {
        path: 'apps/web/src/modules/quality/inspection-screen.tsx',
        text: [
          "import { planningModule } from '../planning/index.ts';",
          "import { BoardScreen } from '../planning/board-screen.tsx';",
          "import type { BoardOrder } from '../planning/board.graphql.ts';",
          "import { qualityRoutes } from './routes.tsx';",
          "const lazy = () => import('../planning/screens.ts');",
          '',
        ].join('\n'),
      },
      {
        path: 'apps/backend/src/modules/quality/core/inspection.service.ts',
        text: [
          "import { ProductionOrderService } from '../../planning/public-api.ts';",
          "export { ProductionOrderTable } from '../../planning/infrastructure/database.ts';",
          "import { pool } from '../../../db/pool.ts';",
          "import { InspectionTable } from '../infrastructure/database.ts';",
          '',
        ].join('\n'),
      },
    ]);

    expect(findings.map(describeFinding)).toEqual([
      'apps/web/src/modules/quality/inspection-screen.tsx:2 imports ../planning/board-screen.tsx',
      'apps/web/src/modules/quality/inspection-screen.tsx:3 imports ../planning/board.graphql.ts',
      'apps/web/src/modules/quality/inspection-screen.tsx:5 imports ../planning/screens.ts',
      'apps/backend/src/modules/quality/core/inspection.service.ts:2 imports ../../planning/infrastructure/database.ts',
    ]);
  });

  it('E02-S05 a backend module may import another module only through its public-api.ts', () => {
    const findings = scan([
      {
        path: 'apps/backend/src/modules/quality/quality.module.ts',
        text: [
          "import { ArticleServiceModule } from '../core/public-api.ts';",
          "import { ArticleService } from '../core/public-api';",
          "import { CoreModule } from '../core';",
          "import { Article } from '../core/index.ts';",
          "import { ArticleService as Api } from '../core/api/index.ts';",
          "import { articles } from '../core/api.ts';",
          "import { ArticleService as Core } from '../core/core/article.service.ts';",
          "import { InspectionModule } from './api/inspection/inspection.module.ts';",
          '',
        ].join('\n'),
      },
    ]);

    expect(findings.map(describeFinding)).toEqual([
      'apps/backend/src/modules/quality/quality.module.ts:3 imports ../core',
      'apps/backend/src/modules/quality/quality.module.ts:4 imports ../core/index.ts',
      'apps/backend/src/modules/quality/quality.module.ts:5 imports ../core/api/index.ts',
      'apps/backend/src/modules/quality/quality.module.ts:6 imports ../core/api.ts',
      'apps/backend/src/modules/quality/quality.module.ts:7 imports ../core/core/article.service.ts',
    ]);
  });

  it("E02-S05 a web module may import another module's folder, its index file and its api file", () => {
    const findings = scan([
      {
        path: 'apps/web/src/modules/quality/routes.tsx',
        text: [
          "import { planningModule } from '../planning';",
          "import { planningLinks } from '../planning/index';",
          "import { releaseOrder } from '../planning/api.ts';",
          "import { BoardScreen } from './screens/board-screen.tsx';",
          "import { createShellRouter } from '../../shell.tsx';",
          '',
        ].join('\n'),
      },
    ]);

    expect(findings).toEqual([]);
  });

  it('E02-S05 the repository passes', () => {
    const files = trackedModuleFiles(root);

    expect(files.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        'apps/backend/package.json',
        'apps/web/package.json',
        'apps/backend/src/web/static-mounts.ts',
        'apps/web/test/setup.ts',
      ]),
    );
    expect(files.map(({ path }) => path)).toContain('apps/web/src/modules/planning/routes.tsx');
    expect(files.map(({ path }) => path)).toContain('apps/backend/src/modules/core/public-api.ts');
    expect(scan(files).map(describeFinding)).toEqual([]);
  });
});
