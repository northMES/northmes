// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { addOperationEquipment } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { addOperationEquipmentHandler } from '../../../core/commands/add-operation-equipment.handler.ts';
import { OperationEquipment } from '../types/operation-equipment.type.ts';

export const AddOperationEquipment = defineCommand(addOperationEquipment, {
  returns: () => OperationEquipment,
  ...addOperationEquipmentHandler,
});
