// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { createHash } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { type commitScheduleChanges, jobScheduled } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { draftScope, lockDraft, readDraft } from '../draft.service.ts';
import { persistPlacement, preparePlacement } from '../placement.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { scheduleConflicts } from '../schedule-conflicts.ts';
import { type DraftContext, writeDraft } from './replace-draft.handler.ts';

type Input = z.output<typeof commitScheduleChanges.input>;
async function load(input: Input, { tx }: DraftContext) {
  const scope = draftScope();
  const current = await lockDraft(tx, scope, input.version);
  const conflicts = current.changes.filter(
    (row) => row.status !== 'OK' && !(row.status === 'LOCK_LOST' && row.holderId === scope.owner),
  );
  if (conflicts.length)
    throw new DomainError({
      code: 'planning.schedule_conflict',
      status: HttpStatus.CONFLICT,
      message: 'Reload your draft and review the affected jobs.',
      details: {
        jobOrderIds: conflicts.map((c) => c.jobOrderId),
        conflicts: conflicts.map(({ jobOrderId, status }) => ({ jobOrderId, reason: status })),
      },
    });
  const prepared = [];
  for (const { jobOrderId, equipmentId, baseVersion, setupStartAt } of current.changes) {
    prepared.push(
      await preparePlacement(tx, scope.plantId, {
        jobOrderId,
        equipmentId,
        baseVersion,
        setupStartAt: setupStartAt.toISOString(),
      }),
    );
  }
  return { scope, current, prepared };
}
// The bus shares one context between payload construction and execution. Keep
// the exact placements checked by validators, even if a calendar changes.
const validated = new WeakMap<DraftContext, Awaited<ReturnType<typeof load>>>();
export const commitScheduleChangesHandler = {
  async buildPayload(input: Input, context: DraftContext) {
    const plan = await load(input, context);
    validated.set(context, plan);
    const { scope, prepared } = plan;
    const moves = prepared.map(({ jobOrderId, equipmentId, baseVersion, setupStartAt }) => ({
      jobOrderId,
      equipmentId,
      baseVersion,
      setupStartAt: setupStartAt.toISOString(),
    }));
    return { plantId: scope.plantId, source: 'draft' as const, moves };
  },
  async handle(input: Input, context: DraftContext) {
    const { tx } = context;
    const { scope, current, prepared } = validated.get(context) ?? (await load(input, context));
    validated.delete(context);
    if (!prepared.length) return current;
    const conflicts = await scheduleConflicts(tx, scope.plantId, prepared);
    if (conflicts.length) {
      const { revision } = await tx
        .selectFrom('planning.plant_plan_state')
        .select('revision')
        .where('scope_id', '=', scope.plantId)
        .executeTakeFirstOrThrow();
      const review = createHash('sha256')
        .update(
          JSON.stringify({
            draft: current.id,
            version: input.version,
            revision,
            placements: prepared.map((p) => [
              p.jobOrderId,
              p.equipmentId,
              p.setupStartAt,
              p.runStartAt,
              p.endAt,
            ]),
            conflicts: conflicts
              .map((c) => JSON.stringify([c.jobOrderId, c.kind, c.otherId]))
              .sort(),
          }),
        )
        .digest('hex');
      if (!input.reason || input.review !== review)
        throw new DomainError({
          code: 'planning.confirm_conflicts',
          status: HttpStatus.CONFLICT,
          message: 'Review the schedule conflicts and enter a reason to proceed.',
          details: { conflicts, review },
        });
    }
    const changed: string[] = [];
    for (const p of prepared) {
      if (!(await persistPlacement(tx, scope.plantId, p))) continue;
      changed.push(p.jobOrderId);
      await context.publish(
        jobScheduled,
        { id: p.jobOrderId, version: p.baseVersion + 1, scopeId: scope.plantId },
        {
          productionOrderId: p.productionOrderId,
          equipmentId: p.equipmentId,
          setupStartAt: p.setupStartAt.toISOString(),
          runStartAt: p.runStartAt.toISOString(),
          endAt: p.endAt.toISOString(),
        },
      );
    }
    await writeDraft(context, scope, []);
    const revision = await advancePlanRevision(tx, scope.plantId, context.publish, changed);
    await sql`insert into planning.schedule_commit(scope_id,actor_id,revision,source,job_order_ids,conflicts,reason)
    values(${scope.plantId},${scope.owner},${revision},'draft',${changed}::uuid[],${JSON.stringify(conflicts)}::jsonb,${input.reason ?? null})`.execute(
      tx,
    );
    return readDraft(tx, scope);
  },
};
