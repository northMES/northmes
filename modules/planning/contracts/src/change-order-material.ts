// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, stockUnit } from '@northmes/contracts';
import { z } from 'zod';
import { createProductionOrder } from './create-production-order.ts';

export const changeOrderMaterial = defineCommandContract({
  name: 'planning.changeOrderMaterial',
  description:
    'Change materials before the operation starts. Use the released operation ID and version. Needs planning.productionOrder:update and read access to orders, articles and warehouses.',
  target: 'existing',
  permission: 'planning.productionOrder:update',
  fields: z
    .object({
      materialId: z.uuid().describe('Active line to edit or retire. Omit to add.').optional(),
      retire: z.boolean().describe('Retire this line without deleting its history.').optional(),
      articleId: z.uuid().describe('Assigned article consumed by the operation.').optional(),
      expectedStockUnit: stockUnit
        .describe(
          'Stock unit shown for the quantity. Required when adding a line or changing its article.',
        )
        .optional(),
      sourceWarehouseId: z.uuid().describe('Active warehouse mapped to the plant.').optional(),
      quantity: createProductionOrder.fields.shape.quantity
        .describe('Total for the order, in stock units, with up to six decimal places.')
        .optional(),
      note: z
        .string()
        .trim()
        .max(1000)
        .regex(/^[^\0]*$/)
        .describe('Optional material instructions. Omit to clear.')
        .optional(),
    })
    .refine(
      ({ retire, materialId, articleId, expectedStockUnit, sourceWarehouseId, quantity, note }) =>
        retire
          ? !!materialId &&
            !articleId &&
            !expectedStockUnit &&
            !sourceWarehouseId &&
            !quantity &&
            note === undefined
          : !!articleId && !!sourceWarehouseId && !!quantity,
      'Supply a complete material or retire an existing line.',
    ),
});
