// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { setProductionOrderDemand } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { setProductionOrderDemandHandler } from '../../../core/commands/set-production-order-demand.handler.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

export const SetProductionOrderDemand = defineCommand(setProductionOrderDemand, {
  returns: () => ProductionOrder,
  ...setProductionOrderDemandHandler,
});
