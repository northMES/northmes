// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { resolveSettings, type SettingSource } from '@northmes/contracts';
import { z } from 'zod';

type SettingsRow = { scope_id: string; overrides: unknown };

/** Bind the module and scoped transaction in load. Return the latest row per requested scope. */
export async function readSettings<Schema extends z.ZodObject>(
  schema: Schema,
  defaults: Partial<z.input<Schema>>,
  { companyId, plantId }: { companyId: string; plantId?: string | undefined },
  load: (scopeIds: string[]) => Promise<readonly SettingsRow[]>,
) {
  type Values = z.output<Schema>;
  const keys = Object.keys(schema.shape);
  const raw = z.strictObject(Object.fromEntries(keys.map((key) => [key, z.unknown().optional()])));
  const parsedDefaults = raw.parse(defaults);
  const rows = await load(plantId === undefined ? [companyId] : [companyId, plantId]);
  // A rollback can encounter fields added by a newer release.
  const overrides = raw.strip();
  function at(id: string) {
    const row = rows.find((item) => item.scope_id === id);
    return row ? overrides.parse(row.overrides) : {};
  }
  const plant: Record<string, unknown> = plantId === undefined ? {} : at(plantId);
  const company = at(companyId);
  const resolved = resolveSettings(raw, parsedDefaults, company, plant);
  // Validate shadowed inputs separately. The complete schema transforms each
  // winning input once and checks cross-field rules on the returned values.
  for (const key of keys) {
    const field = schema.shape[key] as z.ZodType;
    if (plant[key] !== undefined && company[key] !== undefined) field.parse(company[key]);
    if (resolved.sources[key] !== 'default' && parsedDefaults[key] !== undefined)
      field.parse(parsedDefaults[key]);
  }
  const values = schema.parse(resolved.values);
  const sources: Partial<Record<keyof Values, SettingSource>> = {};
  for (const key of keys as (keyof Values)[]) {
    if (values[key] !== undefined) sources[key] = resolved.sources[String(key)] ?? 'default';
  }
  return { values, sources };
}
