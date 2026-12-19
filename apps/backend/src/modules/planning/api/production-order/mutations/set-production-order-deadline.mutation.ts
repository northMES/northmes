// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { setProductionOrderDeadline } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { setProductionOrderDeadlineHandler } from '../../../core/commands/set-production-order-deadline.handler.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

export const SetProductionOrderDeadline = defineCommand(setProductionOrderDeadline, {
  returns: () => ProductionOrder,
  ...setProductionOrderDeadlineHandler,
});
