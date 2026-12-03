// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import '../src/boot/zod-config.ts';

describe('the web build of Zod', () => {
  it("ADR0094 parses without new Function, so a script-src without 'unsafe-eval' reports no violation", () => {
    expect(z.config().jitless).toBe(true);
  });
});
