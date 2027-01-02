// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { setProductionOrderPriority } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { setProductionOrderPriorityHandler } from '../../../core/commands/set-production-order-priority.handler.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

export const SetProductionOrderPriority = defineCommand(setProductionOrderPriority, {
  returns: () => ProductionOrder,
  ...setProductionOrderPriorityHandler,
});
