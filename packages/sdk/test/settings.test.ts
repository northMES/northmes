// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineSettings } from '@northmes/contracts';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { readSettings } from '../src/settings/index.ts';

describe('E06-S08 SDK settings reader', () => {
  const schema = defineSettings({
    limit: z.number().min(0).meta({ label: 'Limit', description: 'Maximum count.' }),
    enabled: z.boolean().meta({ label: 'Enabled', description: 'Allow reminders.' }),
    hour: z.number().meta({ label: 'Hour', description: 'Local hour.' }),
  });
  const defaults = { hour: 9 };
  const scope = { companyId: 'company', plantId: 'plant' };

  it('requests only the company in company mode and falls back when its row is missing', async () => {
    const result = await readSettings(schema, defaults, { companyId: 'company' }, async (ids) => {
      expect(ids).toEqual(['company']);
      return [{ scope_id: 'plant', overrides: { hour: 12 } }];
    });
    expect(result).toStrictEqual({ values: { hour: 9 }, sources: { hour: 'default' } });
  });

  it('reads company and plant together and reports the winning scope for each field', async () => {
    const result = await readSettings(schema, defaults, scope, async (ids) => {
      expect(ids).toEqual(['company', 'plant']);
      return [
        { scope_id: 'other', overrides: { hour: 12 } },
        { scope_id: 'plant', overrides: { enabled: false } },
        { scope_id: 'company', overrides: { limit: 0, enabled: true, future: 1 } },
      ];
    });
    expect(result).toStrictEqual({
      values: { limit: 0, enabled: false, hour: 9 },
      sources: { limit: 'company', enabled: 'plant', hour: 'default' },
    });
    expectTypeOf(result.values.hour).toEqualTypeOf<number>();
    expectTypeOf(result.values.limit).toEqualTypeOf<number | undefined>();
  });

  it('rejects a default outside the declared range', async () => {
    await expect(readSettings(schema, { limit: -1 }, scope, async () => [])).rejects.toThrow(
      z.ZodError,
    );
  });

  it('rejects an invalid company value even when the plant overrides it', async () => {
    await expect(
      readSettings(schema, defaults, scope, async () => [
        { scope_id: 'company', overrides: { limit: -1 } },
        { scope_id: 'plant', overrides: { limit: 3 } },
      ]),
    ).rejects.toThrow(z.ZodError);
  });
});
