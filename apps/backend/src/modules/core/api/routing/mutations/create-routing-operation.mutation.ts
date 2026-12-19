// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createRoutingOperation } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { createRoutingOperationHandler } from '../../../core/commands/create-routing-operation.handler.ts';
import { RoutingOperation } from '../types/routing-operation.type.ts';

export const CreateRoutingOperation = defineCommand(createRoutingOperation, {
  returns: () => RoutingOperation,
  ...createRoutingOperationHandler,
});
