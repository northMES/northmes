// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';

const keys = z.object({
  q: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().trim().min(1).max(100))
    .optional()
    .catch(undefined),
  plant: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/)
    .optional()
    .catch(undefined),
  archived: z.coerce.number().pipe(z.literal(1)).optional().catch(undefined),
  after: z.string().min(1).max(2048).optional().catch(undefined),
  before: z.string().min(1).max(2048).optional().catch(undefined),
  page: z.coerce.number().int().positive().optional().catch(undefined),
});

export function warehouseListSearch(raw: Record<string, unknown>): z.output<typeof keys> {
  const { after, before, page, ...filters } = keys.parse(raw);
  if (!page || Boolean(after) === Boolean(before)) return filters;
  return { ...filters, page, ...(after ? { after } : { before }) };
}
