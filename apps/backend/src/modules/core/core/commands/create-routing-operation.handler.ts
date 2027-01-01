// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import type { createRoutingOperation } from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import type { z } from 'zod';
import { assignedArticles, operationColumns } from '../routing-record.ts';
import { requestCompany } from './company-scope.ts';
import type { CoreContext } from './context.ts';

type Input = z.output<typeof createRoutingOperation.input>;

export const createRoutingOperationHandler = {
  scope: requestCompany,
  async handle(input: Input, { tx, plantId }: CoreContext) {
    if (!plantId) throw new NotFoundException('Choose a plant.');
    const article = await assignedArticles(tx, plantId)
      .select(['id', 'scope_id', 'edit_scope_id'])
      .where('id', '=', input.articleId)
      .forShare()
      .executeTakeFirst();
    if (!article) throw new NotFoundException('Article not found at this plant.');
    await tx
      .insertInto('core.routing')
      .values({
        scope_id: article.scope_id,
        article_id: article.id,
        article_edit_scope_id: article.edit_scope_id,
      })
      .onConflict((c) => c.column('article_id').doNothing())
      .execute();
    const routing = await tx
      .selectFrom('core.routing')
      .select('id')
      .where('article_id', '=', article.id)
      .executeTakeFirstOrThrow();
    await tx
      .insertInto('core.routing_operation')
      .values({
        id: input.id,
        scope_id: article.scope_id,
        routing_id: routing.id,
        operation_number: input.operationNumber,
        name: input.name,
        cycle_time_entry_value: input.cycleTime.value,
        cycle_time_entry_unit: input.cycleTime.unit,
        retool_time_entry_value: input.retoolTime?.value ?? null,
        retool_time_entry_unit: input.retoolTime?.unit ?? null,
        fixed_time_entry_value: input.fixedTime?.value ?? null,
        fixed_time_entry_unit: input.fixedTime?.unit ?? null,
        lead_time_entry_value: input.leadTime?.value ?? null,
        lead_time_entry_unit: input.leadTime?.unit ?? null,
        oee_target_ratio: input.oeeTargetRatio === undefined ? null : Number(input.oeeTargetRatio),
        pieces_per_cycle: input.piecesPerCycle ?? '1',
        cycles_per_piece: input.cyclesPerPiece ?? '1',
        send_ahead_quantity: input.sendAheadQuantity ?? '0',
      })
      .onConflict((c) => c.doNothing())
      .execute();
    const operation = await tx
      .selectFrom('core.routing_operation')
      .select(operationColumns)
      .where('id', '=', input.id)
      .where('routing_id', '=', routing.id)
      .where('operation_number', '=', input.operationNumber)
      .executeTakeFirst();
    if (!operation)
      throw new DomainError({
        code: 'core.routing_operation_conflict',
        status: HttpStatus.CONFLICT,
        message: 'Operation id or number already in use.',
      });
    return operation;
  },
};
