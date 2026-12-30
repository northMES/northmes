// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { linkChildProductionOrder } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { linkChildProductionOrderHandler } from '../../../core/commands/link-child-production-order.handler.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

export const LinkChildProductionOrder = defineCommand(linkChildProductionOrder, {
  returns: () => ProductionOrder,
  ...linkChildProductionOrderHandler,
});
