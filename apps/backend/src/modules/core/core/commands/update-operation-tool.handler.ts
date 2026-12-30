// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { updateOperationTool } from '@northmes/core-contracts';
import type { z } from 'zod';
import { operationTools } from '../routing-record.ts';
import { activeTool } from './add-operation-tool.handler.ts';
import { operationToolTarget, type ToolContext } from './operation-tool-target.ts';

export const updateOperationToolHandler = {
  target: operationToolTarget,
  async handle(input: z.output<typeof updateOperationTool.input>, { tx, target }: ToolContext) {
    await activeTool(tx, target.plant, target.scope_id, target.tool_id);
    await tx
      .updateTable('core.operation_tool')
      .set({ pieces_per_cycle: input.piecesPerCycle ?? null })
      .where('id', '=', target.id)
      .where('scope_id', '=', target.plant)
      .execute();
    return operationTools(tx, target.plant).where('id', '=', target.id).executeTakeFirstOrThrow();
  },
};
