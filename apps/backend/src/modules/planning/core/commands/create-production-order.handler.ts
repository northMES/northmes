// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, ConflictException, HttpStatus } from '@nestjs/common';
import type { createProductionOrder } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { DomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import { routingForRelease } from '../../../core/public-api.ts';
import type { PlanningDatabase } from '../../infrastructure/database.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { recordColumns } from '../production-order.service.ts';

interface CreateContext {
  publish: HandlerContext['publish'];
  tx: Transaction<PlanningDatabase>;
  plantId: string | undefined;
  require(permission: string, scopeId: string): void;
}

export const createProductionOrderHandler = {
  async handle(
    input: z.output<typeof createProductionOrder.input>,
    { tx, plantId, require, publish }: CreateContext,
  ) {
    if (!plantId) throw new BadRequestException('Choose a plant.');
    require('planning.productionOrder:read', plantId);
    require('core.article:read', plantId);
    const number = input.number ?? `PO-${input.id.slice(-12).toUpperCase()}`;
    // Older installations can have duplicate numbers. Serialize new reservations
    // at this plant without renumbering historical records or advancing on retry.
    await tx
      .insertInto('planning.plant_plan_state')
      .values({ scope_id: plantId })
      .onConflict((c) => c.column('scope_id').doNothing())
      .execute();
    await tx
      .selectFrom('planning.plant_plan_state')
      .select('revision')
      .where('scope_id', '=', plantId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const orders = tx.selectFrom('planning.production_order').where('scope_id', '=', plantId);
    const existing = await orders
      .select(recordColumns)
      .where('id', '=', input.id)
      .where('number', '=', number)
      .where('article_id', '=', input.articleId)
      .where('quantity', '=', input.quantity)
      .where('priority', input.priority === undefined ? 'is' : '=', input.priority ?? null)
      .where('creation_deadline_date', '=', sql<Date>`${input.deadlineDate}::date`)
      .where('creation_deadline_time', input.deadlineTime ? '=' : 'is', input.deadlineTime ?? null)
      .executeTakeFirst();
    if (existing) return existing;
    if (await orders.select('id').where('number', '=', number).executeTakeFirst())
      throw new ConflictException('This order number is in use at the plant.');
    const [operation] = await routingForRelease(tx, plantId, input.articleId);
    if (!operation?.stockUnit)
      throw new DomainError({
        code: 'planning.production_order.routing_required',
        status: HttpStatus.PRECONDITION_FAILED,
        message: 'Choose an assigned article with an active routing.',
      });
    const order = await tx
      .insertInto('planning.production_order')
      .values({
        id: input.id,
        scope_id: plantId,
        number,
        article_id: input.articleId,
        quantity: input.quantity,
        priority: input.priority ?? null,
        stock_unit: operation.stockUnit,
        deadline_date: sql<Date>`${input.deadlineDate}::date`,
        deadline_time: input.deadlineTime ?? null,
        creation_deadline_date: sql<Date>`${input.deadlineDate}::date`,
        creation_deadline_time: input.deadlineTime ?? null,
      })
      .onConflict((c) => c.column('id').doNothing())
      .returning(recordColumns)
      .executeTakeFirst();
    if (!order) throw new ConflictException('This order ID is in use.');
    await advancePlanRevision(tx, plantId, publish);
    return order;
  },
};
