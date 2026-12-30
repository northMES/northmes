// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { defineSettings, resolveSettings } from '../src/index.ts';

describe('E06-S08 settings definitions', () => {
  it('names the field missing a label or description at definition time', () => {
    for (const metadata of [
      { label: 'Limit' },
      { description: 'Maximum count.' },
      { label: ' ', description: 'Maximum count.' },
    ]) {
      expect(() => defineSettings({ limit: z.number().meta(metadata) })).toThrow(
        'Missing settings copy for limit',
      );
    }
  });

  const settings = defineSettings({
    enabled: z.boolean().optional().meta({ label: 'Enabled', description: 'Allow reminders.' }),
    limit: z.number().min(0).optional().meta({ label: 'Limit', description: 'Maximum count.' }),
    days: z.array(z.string()).optional().meta({ label: 'Days', description: 'Days to send.' }),
    hour: z.number().optional().meta({ label: 'Hour', description: 'Local hour.' }),
    note: z.string().optional().meta({ label: 'Note', description: 'Extra message.' }),
  });

  it('rejects unknown keys and preserves field constraints', () => {
    expect(settings.safeParse({ extra: true }).success).toBe(false);
    expect(settings.safeParse({ limit: -1 }).success).toBe(false);
    expect(settings.parse({ limit: 0 })).toEqual({ limit: 0 });
  });

  it('keeps fields optional when the defaults dictionary can omit them', () => {
    const defaults: Record<string, number> = {};
    const result = resolveSettings(settings, defaults, {}, {});
    expect(result.values).not.toHaveProperty('hour');
    expectTypeOf(result.values.hour).toEqualTypeOf<number | undefined>();
  });

  it('resolves only declared and defined fields with their winning scope', () => {
    const defaults = { enabled: true, limit: 5, hour: 9, extra: true };
    const company = { enabled: true, limit: 0, days: ['Friday'], other: 1 };
    const plant = { enabled: false, limit: undefined, days: [], unknown: 'ignored' };
    const result = resolveSettings(settings, defaults, company, plant);
    expect(result).toStrictEqual({
      values: { enabled: false, limit: 0, days: [], hour: 9 },
      sources: { enabled: 'plant', limit: 'company', days: 'plant', hour: 'default' },
    });
    expectTypeOf(result.values.hour).toEqualTypeOf<number>();
    expectTypeOf(result.values.note).toEqualTypeOf<string | undefined>();
    expectTypeOf(result.values).not.toHaveProperty('extra');
  });
});
