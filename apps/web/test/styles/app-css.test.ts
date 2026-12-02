// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const appCss = readFileSync(new URL('../../src/styles/app.css', import.meta.url), 'utf8');

/** The statements of app.css outside its comments, in order. */
const statements = appCss
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);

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
});
