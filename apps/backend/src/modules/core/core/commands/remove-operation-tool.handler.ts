// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { removeOperationTool } from '@northmes/core-contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import { operationTools } from '../routing-record.ts';
import { operationToolTarget, type ToolContext } from './operation-tool-target.ts';

export const removeOperationToolHandler = {
  target: operationToolTarget,
  async handle(_input: z.output<typeof removeOperationTool.input>, { tx, target }: ToolContext) {
    const link = await operationTools(tx, target.plant)
      .where('id', '=', target.id)
      .executeTakeFirstOrThrow();
    await tx
      .updateTable('core.operation_tool')
      .set({ archived_at: sql<Date>`now()` })
      .where('id', '=', target.id)
      .where('scope_id', '=', target.plant)
      .execute();
    return link;
  },
};
