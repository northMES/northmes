// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, stockUnit } from '@northmes/contracts';
import { z } from 'zod';

export const recordStockCount = defineCommandContract({
  name: 'planning.recordStockCount',
  target: 'none',
  permission: 'planning.stock:count',
  description:
    'Record an absolute manual count. Needs planning.stock:count and read access to stock, articles and warehouses.',
  fields: z.object({
    warehouseId: z.uuid().describe('Active warehouse mapped to this plant.'),
    articleId: z.uuid().describe('Active article assigned to this plant.'),
    expectedVersion: z
      .int32()
      .min(0)
      .max(2147483646)
      .describe('Last observed count version, zero before the first count.'),
    quantity: z
      .string()
      .regex(/^\d{1,12}(?:\.\d{1,6})?$/)
      .describe('Nonnegative physical quantity as decimal text, up to six fractional digits.'),
    stockUnit: stockUnit.describe('Current article stock unit: PIECE, METRE, KILOGRAM or LITRE.'),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .regex(/^[^\0]*$/)
      .describe('Reason for the count, up to 500 characters.'),
  }),
});
