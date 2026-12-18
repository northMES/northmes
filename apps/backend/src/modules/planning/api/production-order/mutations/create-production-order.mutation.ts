// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createProductionOrder } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { createProductionOrderHandler } from '../../../core/commands/create-production-order.handler.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

export const CreateProductionOrder = defineCommand(createProductionOrder, {
  returns: () => ProductionOrder,
  ...createProductionOrderHandler,
});
