// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { resolveSettings } from '@northmes/contracts';
import { z } from 'zod';

type SettingsRow = { scope_id: string; overrides: unknown };

/** Bind the module and scoped transaction in load. Return the latest row per requested scope. */
export async function readSettings<
  Schema extends z.ZodObject,
  Defaults extends Partial<z.output<Schema>>,
>(
  schema: Schema,
  defaults: Defaults,
  { companyId, plantId }: { companyId: string; plantId?: string | undefined },
  load: (scopeIds: string[]) => Promise<readonly SettingsRow[]>,
) {
  type Values = z.output<Schema>;
  const keys = Object.keys(schema.shape);
  const raw = z.strictObject(Object.fromEntries(keys.map((key) => [key, z.unknown().optional()])));
  const parsedDefaults = raw.parse(defaults) as Defaults;
  const rows = await load(plantId === undefined ? [companyId] : [companyId, plantId]);
  // A rollback can encounter fields added by a newer release.
  const overrides = raw.strip();
  function at(id: string): Partial<Values> {
    const row = rows.find((item) => item.scope_id === id);
    return row ? (overrides.parse(row.overrides) as Partial<Values>) : {};
  }
  const plant: Partial<Values> = plantId === undefined ? {} : at(plantId);
  const company = at(companyId);
  const resolved = resolveSettings(schema, parsedDefaults, company, plant);
  // Validate shadowed inputs separately. The complete schema transforms each
  // winning input once and checks cross-field rules on the returned values.
  for (const key of keys) {
    const field = schema.shape[key] as z.ZodType;
    if (plant[key] !== undefined && company[key] !== undefined) field.parse(company[key]);
    if (resolved.sources[key] !== 'default' && parsedDefaults[key] !== undefined)
      field.parse(parsedDefaults[key]);
  }
  const values = schema.parse(resolved.values) as typeof resolved.values;
  for (const key of keys as (keyof Values)[]) {
    if (values[key] === undefined) delete resolved.sources[key];
    else resolved.sources[key] ??= 'default';
  }
  return { values, sources: resolved.sources };
}
