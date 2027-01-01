// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { updateCustomerOrderLine } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { updateCustomerOrderLineHandler } from '../../../core/commands/customer-order-line.handler.ts';
import { CustomerOrderLine } from '../types/customer-order-line.type.ts';

export const UpdateCustomerOrderLine = defineCommand(updateCustomerOrderLine, {
  returns: () => CustomerOrderLine,
  ...updateCustomerOrderLineHandler,
});
