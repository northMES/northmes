// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { removeOperationTool } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { removeOperationToolHandler } from '../../../core/commands/remove-operation-tool.handler.ts';
import { OperationTool } from '../types/operation-tool.type.ts';

export const RemoveOperationTool = defineCommand(removeOperationTool, {
  returns: () => OperationTool,
  ...removeOperationToolHandler,
});
