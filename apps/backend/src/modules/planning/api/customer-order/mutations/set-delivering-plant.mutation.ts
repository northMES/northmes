// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { setDeliveringPlant } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { setDeliveringPlantHandler } from '../../../core/commands/set-delivering-plant.handler.ts';
import { CustomerOrderLine } from '../types/customer-order-line.type.ts';

export const SetDeliveringPlant = defineCommand(setDeliveringPlant, {
  returns: () => CustomerOrderLine,
  plantFree: true,
  ...setDeliveringPlantHandler,
});
