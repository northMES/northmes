// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { resolveSettings, type SettingSource } from '@northmes/contracts';
import { z } from 'zod';

type SettingsRow = { scope_id: string; overrides: unknown };

// Schema parsers read properties by name, including inherited methods on ordinary objects.
function ownFields(value: unknown) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  return { __proto__: null, ...value };
}

function fieldAt(record: Record<string, unknown>, key: string) {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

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
  const parsedDefaults = raw.parse(ownFields(defaults));
  const rows = await load(plantId === undefined ? [companyId] : [companyId, plantId]);
  // A rollback can encounter fields added by a newer release.
  const overrides = raw.strip();
  function at(id: string) {
    const row = rows.find((item) => item.scope_id === id);
    return row ? overrides.parse(ownFields(row.overrides)) : {};
  }
  const plant: Record<string, unknown> = plantId === undefined ? {} : at(plantId);
  const company = at(companyId);
  const resolved = resolveSettings(raw, parsedDefaults, company, plant);
  // Validate shadowed inputs separately. The complete schema transforms each
  // winning input once and checks cross-field rules on the returned values.
  for (const key of keys) {
    const field = schema.shape[key] as z.ZodType;
    const companyValue = fieldAt(company, key);
    const fallback = fieldAt(parsedDefaults, key);
    if (fieldAt(plant, key) !== undefined && companyValue !== undefined) field.parse(companyValue);
    if (fieldAt(resolved.sources, key) !== 'default' && fallback !== undefined)
      field.parse(fallback);
  }
  const values = schema.parse(ownFields(resolved.values));
  const sources: Partial<Record<keyof Values, SettingSource>> = {};
  for (const key of keys as (keyof Values)[]) {
    if (Object.hasOwn(values, key) && values[key] !== undefined)
      sources[key] = Object.hasOwn(resolved.sources, key)
        ? resolved.sources[String(key)]
        : 'default';
  }
  return { values, sources };
}
