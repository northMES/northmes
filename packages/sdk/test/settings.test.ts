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
  it('only considers own settings when field names also exist on Object.prototype', async () => {
    const names = z.object({
      constructor: z.string(),
      toString: z.string().default('schema'),
      valueOf: z.unknown().optional(),
    });
    const result = await readSettings(
      names,
      { constructor: 'fallback', toString: undefined },
      scope,
      async () => [
        { scope_id: 'company', overrides: { constructor: 'company value' } },
        { scope_id: 'plant', overrides: {} },
      ],
    );
    expect(result.values).toStrictEqual({ constructor: 'company value', toString: 'schema' });
    expect(result.sources).toStrictEqual({ constructor: 'company', toString: 'default' });
  });
  it('accepts schema inputs as defaults and exposes the parsed output type', async () => {
    const converted = z.object({
      count: z.string().transform(Number),
      limit: z.number().transform((n) => (n > 0 ? n : undefined)),
    });
    const result = await readSettings(converted, { count: '7', limit: 0 }, scope, async () => []);
    expectTypeOf(result.values.count).toEqualTypeOf<number>();
    expectTypeOf(result.values.limit).toEqualTypeOf<number | undefined>();
    expect(result.values).toStrictEqual({ count: 7, limit: undefined });
    expect(result.sources).toStrictEqual({ count: 'default' });
  });
  it('keeps schema defaults out of sparse company and plant overrides', async () => {
    const limits = z.object({ limit: z.number().default(1), hour: z.number().default(9) });
    const result = await readSettings(limits, { limit: 9 }, scope, async () => [
      { scope_id: 'company', overrides: { limit: 7 } },
      { scope_id: 'plant', overrides: { limit: undefined } },
    ]);
    expect(result).toStrictEqual({
      values: { limit: 7, hour: 9 },
      sources: { limit: 'company', hour: 'default' },
    });
  });

  it('refines the same transformed value it returns', async () => {
    const limits = z
      .object({ limit: z.number().transform((n) => n + 1) })
      .refine(({ limit }) => limit === 10, 'Expected ten.');
    const read = (limit: number) =>
      readSettings(limits, {}, scope, async () => [{ scope_id: 'company', overrides: { limit } }]);
    await expect(read(9)).resolves.toStrictEqual({
      values: { limit: 10 },
      sources: { limit: 'company' },
    });
    await expect(read(8)).rejects.toThrow('Expected ten.');
  });
  const reminders = schema.refine(({ enabled, limit }) => !enabled || limit > 0, {
    message: 'Enabled reminders need a positive limit.',
  });

  it('checks required fields together after inheriting sparse settings across scopes', async () => {
    const result = await readSettings(reminders, defaults, scope, async () => [
      { scope_id: 'company', overrides: { limit: 3, future: true } },
      { scope_id: 'plant', overrides: { enabled: true } },
    ]);
    expect(result).toStrictEqual({
      values: { limit: 3, enabled: true, hour: 9 },
      sources: { limit: 'company', enabled: 'plant', hour: 'default' },
    });
  });

  it('rejects a plant choice incompatible with the inherited company limit', async () => {
    await expect(
      readSettings(reminders, defaults, scope, async () => [
        { scope_id: 'company', overrides: { limit: 0 } },
        { scope_id: 'plant', overrides: { enabled: true } },
      ]),
    ).rejects.toThrow('Enabled reminders need a positive limit.');
  });

  it('rejects a required limit missing from every scope', async () => {
    await expect(
      readSettings(schema, defaults, scope, async () => [
        { scope_id: 'plant', overrides: { enabled: false } },
      ]),
    ).rejects.toMatchObject({ issues: [{ path: ['limit'] }] });
  });

  it('requests only the company in company mode and falls back when its row is missing', async () => {
    const optional = schema.partial({ enabled: true, limit: true });
    const result = await readSettings(optional, defaults, { companyId: 'company' }, async (ids) => {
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
    expectTypeOf(result.values.limit).toEqualTypeOf<number>();
  });

  it('rejects a default outside the declared range', async () => {
    await expect(
      readSettings(schema, { limit: -1, enabled: true, hour: 9 }, scope, async () => []),
    ).rejects.toThrow(z.ZodError);
  });

  it('rejects an invalid company value even when the plant overrides it', async () => {
    await expect(
      readSettings(schema, defaults, scope, async () => [
        { scope_id: 'company', overrides: { limit: -1 } },
        { scope_id: 'plant', overrides: { limit: 3, enabled: true } },
      ]),
    ).rejects.toThrow(z.ZodError);
  });
});
