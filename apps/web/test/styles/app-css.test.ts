// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readSheet(name: string): string {
  return readFileSync(new URL(`../../src/styles/${name}`, import.meta.url), 'utf8');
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

  it('ADR0094 imports variants.css where it imported shadcn/tailwind.css: after tw-animate-css and before the theme and its dark variant', () => {
    const imports = statements.filter((line) => line.startsWith('@import'));

    expect(imports.slice(1, 4)).toEqual([
      '@import "tw-animate-css";',
      '@import "./variants.css";',
      '@import "./theme.css";',
    ]);
  });

  // The primitives style the state attributes of their parts through these variants, and the
  // combobox list and the sidebar hide their scroll bars with no-scrollbar. Each variant matches
  // the attribute unless it is "false", and through :where, so it adds no specificity.
  it.each([
    'data-open',
    'data-closed',
    'data-checked',
    'data-disabled',
    'data-active',
    'data-horizontal',
    'data-vertical',
  ])('ADR0094 variants.css declares the %s variant the primitives use', (variant) => {
    expect(statementsOf(readSheet('variants.css'))).toContain(`@custom-variant ${variant} {`);
  });

  it('ADR0094 variants.css declares the no-scrollbar utility the combobox and the sidebar use', () => {
    expect(statementsOf(readSheet('variants.css'))).toContain('@utility no-scrollbar {');
  });
});
