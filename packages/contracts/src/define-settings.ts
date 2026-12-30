// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';

export function defineSettings<Fields extends Record<string, z.ZodType>>(fields: Fields) {
  for (const [key, field] of Object.entries(fields)) {
    const metadata = field.meta();
    if (
      typeof metadata?.label !== 'string' ||
      !metadata.label.trim() ||
      !metadata.description?.trim()
    )
      throw new Error(`Missing settings copy for ${key}`);
  }
  return z.strictObject(fields);
}

export type SettingSource = 'default' | 'company' | 'plant';

// A dictionary describes the values it contains, but guarantees no particular key.
type DeclaredDefaults<T> = { [K in keyof T as string extends K ? never : K]: T[K] };

type Resolved<Values, Defaults> = Partial<Values> & {
  [K in keyof Values & keyof DeclaredDefaults<Defaults> as undefined extends Defaults[K]
    ? never
    : K]-?: Exclude<Values[K], undefined>;
};

/** Resolve validated overrides. Only fields with a defined default are guaranteed a value. */
export function resolveSettings<
  Schema extends z.ZodObject,
  Defaults extends Partial<z.output<Schema>>,
>(
  schema: Schema,
  defaults: Defaults,
  company: Partial<z.output<Schema>>,
  plant: Partial<z.output<Schema>>,
) {
  type Values = z.output<Schema>;
  const values: Partial<Values> = {};
  const sources: Partial<Record<keyof Values, SettingSource>> = {};
  const scopes: [SettingSource, Partial<Values>][] = [
    ['plant', plant],
    ['company', company],
    ['default', defaults],
  ];
  for (const key of Object.keys(schema.shape) as (keyof Values)[]) {
    for (const [source, overrides] of scopes) {
      if (!Object.hasOwn(overrides, key) || overrides[key] === undefined) continue;
      values[key] = overrides[key];
      sources[key] = source;
      break;
    }
  }
  return { values: values as Resolved<Values, Defaults>, sources };
}
