// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineEventContract } from '@northmes/contracts';
import { z } from 'zod';
import { createProductionOrder } from './create-production-order.ts';

const quantity = createProductionOrder.fields.shape.quantity;
const lineFields = z.object({
  articleId: z.uuid().describe('Article ordered by this customer.'),
  quantity,
  expectedDeliveryDate: createProductionOrder.fields.shape.deadlineDate.describe(
    'Requested delivery date as YYYY-MM-DD.',
  ),
});
export const createCustomerOrderLine = defineCommandContract({
  name: 'planning.createCustomerOrderLine',
  target: 'new',
  permission: 'planning.customerOrder:create',
  description:
    'Add a company line before setting a delivering plant. Needs planning.customerOrder:create at the company and read access to articles and orders.',
  fields: lineFields.extend({
    customerOrderId: z.uuid().describe('Company header ID.'),
    lineNumber: z.int32().min(1).describe('Unique number in this order.'),
  }),
});
export const updateCustomerOrderLine = defineCommandContract({
  name: 'planning.updateCustomerOrderLine',
  target: 'existing',
  permission: 'planning.customerOrder:update',
  description:
    'Replace article, quantity and delivery date. Needs planning.customerOrder:update at the line and read access to articles and orders.',
  fields: lineFields,
});
const headerFields = z.object({
  number: createProductionOrder.fields.shape.number
    .unwrap()
    .describe('Unique customer order number in this company.'),
  customerId: z.uuid().describe('Customer in this company.'),
  customerOwnNumber: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[^\p{Cc}]+$/u)
    .describe("Customer's reference. Omit to clear.")
    .optional(),
});
export const createCustomerOrder = defineCommandContract({
  name: 'planning.createCustomerOrder',
  target: 'new',
  permission: 'planning.customerOrder:create',
  description:
    'Create a company header. Needs planning.customerOrder:create at the company and read access to customers and orders.',
  fields: headerFields,
});
export const updateCustomerOrder = defineCommandContract({
  name: 'planning.updateCustomerOrder',
  target: 'existing',
  permission: 'planning.customerOrder:update',
  description:
    'Replace a company header. Needs planning.customerOrder:update at the company and read access to customers and orders.',
  fields: headerFields,
});
export const customerOrderChanged = defineEventContract({
  name: 'planning.customer_order.changed',
  entity: 'planning.customer_order',
  version: 1,
  data: z.object({ customerId: z.uuid() }),
});
export const setDeliveringPlant = defineCommandContract({
  name: 'planning.setDeliveringPlant',
  description:
    'Move a customer order line. Needs planning.customerOrder:assign at the company. For a move between plants omit the plant header and send companyId.',
  target: 'existing',
  permission: 'planning.customerOrder:assign',
  fields: z
    .object({
      companyId: z.uuid().describe('Company when operating without a plant header.').optional(),
      deliveringPlantId: z.uuid().describe('Plant in the company to deliver this line.').optional(),
      clear: z.boolean().describe('Return this line to the company.').optional(),
    })
    .refine(
      (v) => (v.clear ? !v.deliveringPlantId : !!v.deliveringPlantId),
      'Choose a plant or clear it.',
    ),
});
export const customerOrderLineChanged = defineEventContract({
  name: 'planning.customer_order_line.changed',
  entity: 'planning.customer_order_line',
  version: 1,
  data: z.object({ customerOrderId: z.uuid() }),
});
export const setProductionOrderDemand = defineCommandContract({
  name: 'planning.setProductionOrderDemand',
  description:
    'Allocate a production order to one customer order line, replace its quantity or unlink. Needs planning.customerOrder:supply and read and update access to the production order.',
  target: 'existing',
  permission: 'planning.customerOrder:supply',
  fields: z
    .object({
      customerOrderLineId: z.uuid().describe('Line at this plant or its company.'),
      expectedLineVersion: z.int32().min(1).describe('Version of the line before this allocation.'),
      quantity: quantity.optional(),
      unlink: z
        .boolean()
        .describe('Retire the current allocation instead of setting a quantity.')
        .optional(),
    })
    .refine(
      (v) => (v.unlink ? v.quantity === undefined : v.quantity !== undefined),
      'Enter a quantity or unlink the line.',
    ),
});

export const demandChanged = defineEventContract({
  name: 'planning.production_order_demand.changed',
  entity: 'planning.production_order_demand',
  version: 1,
  data: z.object({
    productionOrderId: z.uuid(),
    customerOrderLineId: z.uuid(),
    quantity: quantity.nullable(),
  }),
});
