// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { globSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const web = fileURLToPath(new URL('../../', import.meta.url));
const styles = resolve(web, 'src/styles');

function readSheet(name: string): string {
  return readFileSync(resolve(styles, name), 'utf8');
}

// The stylesheets app.css imports that bear on variants: Tailwind's own and tw-animate-css. The
// fonts and react-grid-layout's sheet declare no variant, so they load as empty sheets here.
const packageSheets: Record<string, string> = {
  tailwindcss: resolve(web, 'node_modules/tailwindcss/index.css'),
  'tw-animate-css': resolve(web, 'node_modules/tw-animate-css/dist/tw-animate.css'),
};

/** The CSS that Tailwind builds from app.css, its imports resolved, for the given class names. */
async function buildAppCss(candidates: string[]): Promise<string> {
  const compiler = await compile(readSheet('app.css'), {
    base: styles,
    async loadStylesheet(id, base) {
      const path = id.startsWith('.') ? resolve(base, id) : packageSheets[id];
      if (path === undefined) {
        return { path: id, base, content: '' };
      }
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
    },
  });
  return compiler.build(candidates);
}

/** The selectors of the rule that `.<candidate>` heads in built CSS, without the class itself. */
function selectorsOf(css: string, candidate: string): string[] {
  const className = `.${candidate.replace(/[:[\]]/g, '\\$&')}`;
  const head = css.split('\n').find((line) => line.trim().startsWith(className));
  return (head ?? '')
    .trim()
    .replace(/\s*\{$/, '')
    .split(/,\s*/)
    .filter(Boolean)
    .map((selector) => selector.replace(className, ''));
}

/** The statements of a sheet outside its comments, in order. */
function statementsOf(css: string): string[] {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

const appCss = readSheet('app.css');
const statements = statementsOf(appCss);

describe('app.css', () => {
  it('E04-S01 declares the ui-sdk cascade layer before Tailwind, so the utilities win over UI SDK base rules (ADR 0094)', () => {
    const layer = statements.indexOf('@layer ui-sdk;');
    const tailwind = statements.findIndex((line) => line.startsWith('@import "tailwindcss"'));

    expect(layer).toBe(0);
    expect(tailwind).toBeGreaterThan(layer);
  });

  it('E04-S01 does not import UI SDK web.css, since the look comes from the tokens (ADR 0094)', () => {
    expect(appCss).not.toContain('@ui-sdk/core/web.css');
  });

  it('ADR0094 imports no stylesheet of the shadcn package, which is gone', () => {
    expect(statements.filter((line) => line.includes('shadcn'))).toEqual([]);
  });

  it('ADR0094 imports variants.css at the place shadcn/tailwind.css had: after tw-animate-css and before theme.css', () => {
    const imports = statements.filter((line) => line.startsWith('@import'));

    expect(imports.slice(1, 4)).toEqual([
      '@import "tw-animate-css";',
      '@import "./variants.css";',
      '@import "./theme.css";',
    ]);
  });

  // The primitives style the state attributes of their parts through these variants. Each matches
  // the UI SDK attribute unless its value is "false", or the data-state value of the same name,
  // and wraps each selector in :where, so it adds no specificity.
  it.each([
    ['data-open', [':where([data-state="open"])', ':where([data-open]:not([data-open="false"]))']],
    [
      'data-closed',
      [':where([data-state="closed"])', ':where([data-closed]:not([data-closed="false"]))'],
    ],
    [
      'data-checked',
      [':where([data-state="checked"])', ':where([data-checked]:not([data-checked="false"]))'],
    ],
    [
      'data-disabled',
      [':where([data-disabled="true"])', ':where([data-disabled]:not([data-disabled="false"]))'],
    ],
    [
      'data-active',
      [':where([data-state="active"])', ':where([data-active]:not([data-active="false"]))'],
    ],
    ['data-horizontal', [':where([data-orientation="horizontal"])']],
    ['data-vertical', [':where([data-orientation="vertical"])']],
  ])(
    'ADR0094 Tailwind builds the %s variant of variants.css with the selectors %j',
    async (variant, selectors) => {
      const candidate = `${variant}:flex`;

      expect(selectorsOf(await buildAppCss([candidate]), candidate)).toEqual(selectors);
    },
  );

  it("ADR0094 Tailwind places the rules of variants.css's variants after the dark variant's, so a state class wins over a dark class on the same property", async () => {
    const css = await buildAppCss(['data-open:flex', 'dark:flex']);

    expect(css.indexOf('.data-open\\:flex')).toBeGreaterThan(css.indexOf('.dark\\:flex'));
  });

  it('ADR0094 every data-<name>: variant a class under src uses builds, and each one that shadcn/tailwind.css declared comes from variants.css', async () => {
    // Without its declaration in variants.css, Tailwind's own data-<name> variant would build
    // [data-<name>] in its place, which also matches "false" and adds specificity.
    const shadcn = [
      'data-open',
      'data-closed',
      'data-checked',
      'data-unchecked',
      'data-selected',
      'data-disabled',
      'data-active',
      'data-horizontal',
      'data-vertical',
    ];
    const declared = statementsOf(readSheet('variants.css'))
      .map((line) => /^@custom-variant (\S+) \{$/.exec(line)?.[1])
      .filter((name) => name !== undefined);
    const used = new Set(
      globSync('src/**/*.{ts,tsx}', { cwd: web }).flatMap((path) =>
        [...readFileSync(resolve(web, path), 'utf8').matchAll(/(?<![\w-])(data-[a-z-]+):/g)].map(
          (match) => match[1] ?? '',
        ),
      ),
    );
    const candidates = [...used].map((variant) => `${variant}:flex`);
    const css = await buildAppCss(candidates);

    expect(used.size).toBeGreaterThan(0);
    expect(candidates.filter((candidate) => selectorsOf(css, candidate).length === 0)).toEqual([]);
    expect([...used].filter((name) => shadcn.includes(name) && !declared.includes(name))).toEqual(
      [],
    );
  });

  it('ADR0094 variants.css declares the no-scrollbar utility the combobox and the sidebar use', () => {
    expect(statementsOf(readSheet('variants.css'))).toContain('@utility no-scrollbar {');
  });
});
