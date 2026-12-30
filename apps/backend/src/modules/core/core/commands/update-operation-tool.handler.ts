// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { operationToolChanged, type updateOperationTool } from '@northmes/core-contracts';
import type { z } from 'zod';
import { operationTools } from '../routing-record.ts';
import { activeTool } from './add-operation-tool.handler.ts';
import { operationToolTarget, type ToolContext } from './operation-tool-target.ts';

export const updateOperationToolHandler = {
  target: operationToolTarget,
  async handle(
    input: z.output<typeof updateOperationTool.input>,
    { tx, target, publish }: ToolContext,
  ) {
    await activeTool(tx, target.plant, target.scope_id, target.tool_id);
    const changed = await tx
      .updateTable('core.operation_tool')
      .set({ pieces_per_cycle: input.piecesPerCycle ?? null })
      .where('id', '=', target.id)
      .where('scope_id', '=', target.plant)
      .returning(['id', 'version', 'scope_id as scopeId'])
      .executeTakeFirstOrThrow();
    await publish(operationToolChanged, changed, {});
    return operationTools(tx, target.plant).where('id', '=', target.id).executeTakeFirstOrThrow();
  },
};
