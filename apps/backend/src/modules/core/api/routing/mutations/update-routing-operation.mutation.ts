// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { updateRoutingOperation } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { updateRoutingOperationHandler } from '../../../core/commands/update-routing-operation.handler.ts';
import { RoutingOperation } from '../types/routing-operation.type.ts';

export const UpdateRoutingOperation = defineCommand(updateRoutingOperation, {
  returns: () => RoutingOperation,
  ...updateRoutingOperationHandler,
});
