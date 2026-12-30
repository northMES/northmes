// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import { jobLockChanged, type setOperationLocked } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { conflict, draftScope, lockPlan } from '../draft.service.ts';
import { operationColumns } from '../job-order.service.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import type { DraftContext } from './replace-draft.handler.ts';

export const setOperationLockedHandler = {
  async handle(
    { operationId, locked, expectedVersion }: z.output<typeof setOperationLocked.input>,
    { tx, publish }: DraftContext,
  ) {
    const { plantId, owner } = draftScope();
    // Take the plant before the operation, in the same order as Save.
    await lockPlan(tx, plantId);
    const operation = await tx
      .selectFrom('planning.production_order_operation')
      .select(operationColumns)
      .select('production_order_id')
      .where('scope_id', '=', plantId)
      .where('id', '=', operationId)
      .forUpdate()
      .executeTakeFirst();
    if (!operation) throw new NotFoundException('Operation not found.');
    if (operation.version !== expectedVersion)
      throw new DomainError({
        code: 'core.version_conflict',
        status: HttpStatus.CONFLICT,
        message: 'The operation changed. Reload the plan.',
      });
    const reservation = await sql`select 1 from planning.soft_lock
      where scope_id=${plantId} and production_order_id=${operation.production_order_id}
        and holder_user_id<>${owner} and expires_at>statement_timestamp()`.execute(tx);
    if (reservation.rows.length) throw conflict('order_locked');
    if (operation.isLocked === locked) return operation;
    const updated = await tx
      .updateTable('planning.production_order_operation')
      .set({ is_locked: locked })
      .where('scope_id', '=', plantId)
      .where('id', '=', operation.id)
      .returning(operationColumns)
      .executeTakeFirstOrThrow();
    const jobs = await tx
      .selectFrom('planning.job_order')
      .select(['id', 'version'])
      .where('scope_id', '=', plantId)
      .where('production_order_operation_id', '=', operation.id)
      .orderBy('id')
      .forUpdate()
      .execute();
    await advancePlanRevision(
      tx,
      plantId,
      publish,
      jobs.map((job) => job.id),
    );
    for (const job of jobs) {
      await publish(
        jobLockChanged,
        { ...job, scopeId: plantId },
        {
          productionOrderId: operation.production_order_id,
          operationId: operation.id,
          operationVersion: updated.version,
          locked,
        },
      );
    }
    return updated;
  },
};
