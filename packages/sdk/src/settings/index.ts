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
  // Only the effective settings have all the fields needed for object refinements.
  const fields = z.strictObject(schema.shape).partial();
  const parsedDefaults = fields.parse(defaults) as Defaults;
  const rows = await load(plantId === undefined ? [companyId] : [companyId, plantId]);
  // A rollback can encounter fields added by a newer release.
  const overrides = fields.strip();
  function at(id: string): Partial<z.output<Schema>> {
    const row = rows.find((item) => item.scope_id === id);
    return row ? (overrides.parse(row.overrides) as Partial<z.output<Schema>>) : {};
  }
  const plant = plantId === undefined ? {} : at(plantId);
  const resolved = resolveSettings(schema, parsedDefaults, at(companyId), plant);
  schema.parse(resolved.values);
  return resolved;
}
