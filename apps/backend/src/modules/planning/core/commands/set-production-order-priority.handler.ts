// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import type { setProductionOrderPriority } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { PlanningDatabase, ProductionOrderTable } from '../../infrastructure/database.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { recordColumns } from '../production-order.service.ts';
import { releaseProductionOrderHandler } from './release-production-order.handler.ts';

export const setProductionOrderPriorityHandler = {
  target: releaseProductionOrderHandler.target,
  async handle(
    { id, priority: requested }: z.output<typeof setProductionOrderPriority.input>,
    {
      tx,
      publish,
      require,
      target,
    }: Pick<HandlerContext, 'require' | 'publish'> & {
      tx: Transaction<PlanningDatabase>;
      target: Selectable<ProductionOrderTable>;
    },
  ) {
    const plant = target.scope_id;
    require('planning.productionOrder:read', plant);
    const priority = requested ?? null;
    const current = await tx
      .selectFrom('planning.production_order')
      .select(recordColumns)
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    if (!current.manualStockOrder)
      throw new DomainError({
        code: 'planning.production_order.not_manual',
        status: HttpStatus.PRECONDITION_FAILED,
        message: 'Only a manual stock order can change priority.',
      });
    if (current.priority === priority) return current;
    await advancePlanRevision(tx, plant, publish);
    return tx
      .updateTable('planning.production_order')
      .set({
        priority,
        creation_priority: sql<
          number | null
        >`case when priority_edited then creation_priority else priority end`,
        priority_edited: true,
      })
      .where('id', '=', id)
      .returning(recordColumns)
      .executeTakeFirstOrThrow();
  },
};
