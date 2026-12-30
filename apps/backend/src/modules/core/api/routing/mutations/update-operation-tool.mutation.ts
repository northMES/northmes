// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { updateOperationTool } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { updateOperationToolHandler } from '../../../core/commands/update-operation-tool.handler.ts';
import { OperationTool } from '../types/operation-tool.type.ts';

export const UpdateOperationTool = defineCommand(updateOperationTool, {
  returns: () => OperationTool,
  ...updateOperationToolHandler,
});
