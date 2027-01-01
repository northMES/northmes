// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createCustomerOrder } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { createCustomerOrderHandler } from '../../../core/commands/customer-order.handler.ts';
import { CustomerOrder } from '../types/customer-order.type.ts';

export const CreateCustomerOrder = defineCommand(createCustomerOrder, {
  returns: () => CustomerOrder,
  ...createCustomerOrderHandler,
});
