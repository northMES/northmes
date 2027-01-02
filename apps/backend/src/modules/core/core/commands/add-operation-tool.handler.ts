// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import { type addOperationTool, operationToolChanged } from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import type { z } from 'zod';
import { assignedOperations, operationTools } from '../routing-record.ts';
import { requestCompany } from './company-scope.ts';
import type { CoreContext } from './context.ts';

export function checkToolAccess({ plantId, require }: Pick<CoreContext, 'plantId' | 'require'>) {
  if (!plantId) throw new NotFoundException('Choose a plant.');
  require('core.routing:read', plantId);
  require('core.tool:read', plantId);
  require('core.article:read', plantId);
  return plantId;
}

export async function activeTool(
  tx: CoreContext['tx'],
  plant: string,
  company: string,
  id: string,
) {
  const tool = await tx
    .selectFrom('core.tool')
    .select(['id', 'scope_span'])
    .where('id', '=', id)
    .where('company_id', '=', company)
    .where('scope_id', 'in', [company, plant])
    .where('archived_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (!tool)
    throw new DomainError({
      code: 'core.crossScopeReference',
      status: HttpStatus.BAD_REQUEST,
      message: 'Choose an active tool available at this plant.',
    });
  return tool;
}

export const addOperationToolHandler = {
  scope: requestCompany,
  async handle(input: z.output<typeof addOperationTool.input>, context: CoreContext) {
    const { tx } = context;
    const plant = checkToolAccess(context);
    const operation = await assignedOperations(tx, plant)
      .select(['id', 'scope_id'])
      .where('id', '=', input.routingOperationId)
      .executeTakeFirst();
    if (!operation) throw new NotFoundException('Operation not found at this plant.');
    const tool = await activeTool(tx, plant, operation.scope_id, input.toolId);
    const scope = await tx
      .selectFrom('core.scope')
      .select('span')
      .where('id', '=', plant)
      .executeTakeFirstOrThrow();
    const inserted = await tx
      .insertInto('core.operation_tool')
      .values({
        id: input.id,
        company_id: operation.scope_id,
        scope_id: plant,
        scope_span: scope.span,
        ref_span: tool.scope_span,
        routing_operation_id: operation.id,
        tool_id: tool.id,
        pieces_per_cycle: input.piecesPerCycle ?? null,
      })
      .onConflict((c) => c.doNothing())
      .returning(['id', 'version', 'scope_id as scopeId'])
      .executeTakeFirst();
    if (inserted) await context.publish(operationToolChanged, inserted, {});
    const link = await operationTools(tx, plant)
      .where('id', '=', input.id)
      .where('routing_operation_id', '=', operation.id)
      .where('tool_id', '=', tool.id)
      .where('pieces_per_cycle', input.piecesPerCycle ? '=' : 'is', input.piecesPerCycle ?? null)
      .executeTakeFirst();
    if (!link)
      throw new DomainError({
        code: 'core.operation_tool_conflict',
        status: HttpStatus.CONFLICT,
        message: 'This assignment or id already exists.',
      });
    return link;
  },
};
