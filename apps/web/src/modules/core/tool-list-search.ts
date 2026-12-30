// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';
import { commaList, type Scope } from './comma-list.ts';
export type ToolScope = Scope;
export interface ToolListSearch {
  readonly q?: string;
  readonly scope?: readonly ToolScope[];
  readonly archived?: 1;
  readonly source?: readonly ('erp' | 'import' | 'northmes')[];
  readonly unused?: 1;
}

const flag = z
  .union([z.literal(1), z.literal('1'), z.literal(true)])
  .transform(() => 1 as const)
  .optional()
  .catch(undefined);

const keys = z.object({
  q: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().trim().min(1).max(100))
    .optional()
    .catch(undefined),
  scope: commaList(['company', 'plant'] as const),
  archived: flag,
  source: commaList(['erp', 'import', 'northmes'] as const),
  unused: flag,
});

export function toolListSearch(raw: Record<string, unknown>): ToolListSearch {
  return Object.fromEntries(
    Object.entries(keys.parse(raw)).filter(([, value]) => value !== undefined),
  ) as ToolListSearch;
}

/** A view as the URL holds it: each filter's picked values as a comma list. */
export function urlSearchOf(view: ToolListSearch): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(view).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join(',') : value,
    ]),
  );
}
