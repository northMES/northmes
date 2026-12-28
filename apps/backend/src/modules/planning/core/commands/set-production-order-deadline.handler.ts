// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { setProductionOrderDeadline } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { PlanningDatabase } from '../../infrastructure/database.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { recordColumns } from '../production-order.service.ts';
import { releaseProductionOrderHandler } from './release-production-order.handler.ts';

export const setProductionOrderDeadlineHandler = {
  target: releaseProductionOrderHandler.target,
  async handle(
    { id, deadlineDate, deadlineTime }: z.output<typeof setProductionOrderDeadline.input>,
    { tx, publish }: { tx: Transaction<PlanningDatabase>; publish: HandlerContext['publish'] },
  ) {
    const { scope_id: plant, ...current } = await tx
      .selectFrom('planning.production_order')
      .select('scope_id')
      .select(recordColumns)
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    if (
      current.deadlineDate === (deadlineDate ?? null) &&
      current.deadlineTime === (deadlineTime ?? null)
    )
      return current;
    await advancePlanRevision(tx, plant, publish);
    return tx
      .updateTable('planning.production_order')
      .set({
        deadline_date: sql<Date | null>`${deadlineDate ?? null}::date`,
        deadline_time: deadlineTime ?? null,
      })
      .where('id', '=', id)
      .returning(recordColumns)
      .executeTakeFirstOrThrow();
  },
};
