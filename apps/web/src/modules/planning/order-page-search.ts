// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';

const cursor = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/)
  .max(2048);
const paging = z
  .object({
    page: z.coerce.number().int().min(2).max(100000000),
    after: cursor.optional(),
    before: cursor.optional(),
  })
  .refine((value) => !!value.after !== !!value.before);

/** An order's page in the URL: its open tab, General unless tab says History (design ui-222). */
export interface OrderPageSearch {
  readonly source?: 'plant';
  readonly page?: number;
  readonly after?: string;
  readonly before?: string;
  readonly materialPage?: number;
  readonly materialAfter?: string;
  readonly materialBefore?: string;
  readonly tab?: 'history';
}

/** The URL search of an order's page, for its route's validateSearch; another tab falls back. */
export function orderPageSearch(raw: Record<string, unknown>): OrderPageSearch {
  if (raw.source === 'plant') {
    const parsed = paging.safeParse(raw);
    const materials = paging.safeParse({
      page: raw.materialPage,
      after: raw.materialAfter,
      before: raw.materialBefore,
    });
    return {
      source: 'plant',
      ...(parsed.success && parsed.data),
      ...(materials.success && {
        materialPage: materials.data.page,
        ...(materials.data.after && { materialAfter: materials.data.after }),
        ...(materials.data.before && { materialBefore: materials.data.before }),
      }),
    };
  }
  return raw.tab === 'history' ? { tab: 'history' } : {};
}
