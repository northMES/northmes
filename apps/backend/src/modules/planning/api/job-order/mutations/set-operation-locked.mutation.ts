// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { setOperationLocked } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { setOperationLockedHandler } from '../../../core/commands/set-operation-locked.handler.ts';
import { ProductionOrderOperation } from '../types/production-order-operation.type.ts';

export const SetOperationLocked = defineCommand(setOperationLocked, {
  returns: () => ProductionOrderOperation,
  ...setOperationLockedHandler,
});
