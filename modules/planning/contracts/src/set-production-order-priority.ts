// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';
import { createProductionOrder } from './create-production-order.ts';

export const setProductionOrderPriority = defineCommandContract({
  name: 'planning.setProductionOrderPriority',
  description:
    'Replace a manual stock order priority or clear it with null or omission. Needs planning.productionOrder:read and planning.productionOrder:update.',
  target: 'existing',
  permission: 'planning.productionOrder:update',
  fields: z.object({ priority: createProductionOrder.fields.shape.priority }),
});
