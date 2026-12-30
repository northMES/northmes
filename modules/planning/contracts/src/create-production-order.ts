// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';
import { setProductionOrderDeadline } from './set-production-order-deadline.ts';

export const createProductionOrder = defineCommandContract({
  name: 'planning.createProductionOrder',
  description:
    'Create a stock order for an assigned article with a routing. Needs planning.productionOrder:create, planning.productionOrder:read and core.article:read.',
  target: 'new',
  permission: 'planning.productionOrder:create',
  fields: z.object({
    number: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9][\w-]{0,31}$/)
      .refine((value) => value.toLowerCase() !== 'new')
      .describe('Plant order number. Omit for a number based on the order ID.')
      .optional(),
    articleId: z.uuid().describe('Article to produce at this plant.'),
    quantity: z
      .string()
      .regex(/^\d{1,12}(?:\.\d{1,6})?$/)
      .refine((value) => /[1-9]/.test(value))
      .describe('Positive quantity in stock units, as decimal text.'),
    deadlineDate: setProductionOrderDeadline.fields.shape.deadlineDate.unwrap(),
    deadlineTime: setProductionOrderDeadline.fields.shape.deadlineTime,
    priority: z
      .int32()
      .min(1)
      .max(9999)
      .describe(
        'Priority from 1 to 9999. For equal deadlines, lower numbers come first and unassigned orders come last.',
      )
      .optional(),
  }),
});
