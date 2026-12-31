// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { createHash } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { type commitScheduleChanges, jobScheduled, jobSplit } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { draftScope, lockDraft, readDraft } from '../draft.service.ts';
import { persistPlacement, preparePlacement } from '../placement.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { scheduleConflicts } from '../schedule-conflicts.ts';
import { persistSplit, prepareSplit } from '../split.ts';
import { type DraftContext, writeDraft } from './replace-draft.handler.ts';

type Input = z.output<typeof commitScheduleChanges.input>;
async function load(input: Input, { tx }: DraftContext) {
  const scope = draftScope();
  const current = await lockDraft(tx, scope, input.version);
  if ((input.expectedSplitCount ?? 0) !== current.splits.length)
    throw new DomainError({
      code: 'planning.split_count_mismatch',
      status: HttpStatus.CONFLICT,
      message: 'Reload the draft in a client that shows job splits and review them before saving.',
    });
  const conflicts: { jobOrderId: string; reason: string }[] = [];
  const prepared = [];
  const splits = [];
  for (const row of [...current.changes, ...current.splits]) {
    const { jobOrderId, status, holderId } = row;
    if (status !== 'OK' && !(status === 'LOCK_LOST' && holderId === scope.owner)) {
      conflicts.push({ jobOrderId, reason: status });
      continue;
    }
    try {
      if (row.kind === 'split') {
        const split = await prepareSplit(tx, scope.plantId, row);
        splits.push(split);
        if (split.placement) prepared.push(split.placement);
        continue;
      }
      const { equipmentId, toolId, baseVersion, setupStartAt } = row;
      prepared.push(
        await preparePlacement(tx, scope.plantId, {
          jobOrderId,
          equipmentId,
          toolId,
          baseVersion,
          setupStartAt: setupStartAt.toISOString(),
        }),
      );
    } catch (error) {
      if (!(error instanceof DomainError) || error.details?.jobOrderId !== jobOrderId) throw error;
      conflicts.push({ jobOrderId, reason: error.code });
    }
  }
  if (conflicts.length)
    throw new DomainError({
      code: 'planning.schedule_conflict',
      status: HttpStatus.CONFLICT,
      message: 'Reload your draft and review the affected jobs.',
      details: {
        jobOrderIds: conflicts.map((c) => c.jobOrderId),
        conflicts,
      },
    });
  return { scope, current, prepared, splits };
}
// The bus shares one context between payload construction and execution. Keep
// the exact placements checked by validators, even if a calendar changes.
const validated = new WeakMap<DraftContext, Awaited<ReturnType<typeof load>>>();
export const commitScheduleChangesHandler = {
  async buildPayload(input: Input, context: DraftContext) {
    const plan = await load(input, context);
    validated.set(context, plan);
    const { scope, prepared } = plan;
    const moves = prepared.map(
      ({ jobOrderId, equipmentId, toolId, baseVersion, setupStartAt, runStartAt, endAt }) => ({
        jobOrderId,
        equipmentId,
        toolId,
        baseVersion,
        setupStartAt: setupStartAt.toISOString(),
        runStartAt: runStartAt.toISOString(),
        endAt: endAt.toISOString(),
      }),
    );
    const splits = plan.splits.map(({ jobOrderId, baseVersion, newJobOrderId, quantity }) => ({
      jobOrderId,
      baseVersion,
      newJobOrderId,
      quantity,
    }));
    return { plantId: scope.plantId, source: 'draft' as const, moves, splits };
  },
  async handle(input: Input, context: DraftContext) {
    const { tx } = context;
    const { scope, current, prepared, splits } =
      validated.get(context) ?? (await load(input, context));
    validated.delete(context);
    const previousEnds = new Map<string, Date>();
    for (const split of splits) {
      await persistSplit(tx, scope.plantId, split);
      if (split.placement) previousEnds.set(split.jobOrderId, split.previousEnd);
    }
    const conflicts = prepared.length
      ? await scheduleConflicts(tx, scope.plantId, prepared, previousEnds)
      : [];
    if (!conflicts.length && (input.review || input.reason))
      throw new DomainError({
        code: 'planning.review_changed',
        status: HttpStatus.CONFLICT,
        message: 'The reviewed conflicts no longer apply. Refresh the plan before saving again.',
      });
    if (!prepared.length && !splits.length) return { ...current, revision: null, placements: [] };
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
            splits: splits.map((s) => [
              s.jobOrderId,
              s.newJobOrderId,
              s.quantity,
              s.remainingQuantity,
            ]),
            placements: prepared.map((p) => [
              p.jobOrderId,
              p.equipmentId,
              p.toolId,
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
      if (!input.reason || input.review !== review) {
        // A conflicting job may be outside the planner's draft and loaded dates.
        const ids = [...new Set(conflicts.flatMap((c) => (c.otherId ? [c.otherId] : [])))];
        const jobs = ids.length
          ? await tx
              .selectFrom('planning.job_order_detail')
              .select(['id', 'display_number'])
              .where('scope_id', '=', scope.plantId)
              .where('id', 'in', ids)
              .execute()
          : [];
        const numbers = new Map(jobs.map((job) => [job.id, job.display_number]));
        throw new DomainError({
          code: 'planning.confirm_conflicts',
          status: HttpStatus.CONFLICT,
          message: 'Review the schedule conflicts and enter a reason to proceed.',
          details: {
            conflicts: conflicts.map((c) =>
              c.otherId ? { ...c, otherDisplayNumber: numbers.get(c.otherId) } : c,
            ),
            review,
          },
        });
      }
    }
    const changed: string[] = [];
    for (const s of splits) {
      changed.push(s.jobOrderId, s.newJobOrderId);
      await context.publish(
        jobSplit,
        { id: s.jobOrderId, version: s.baseVersion + 1, scopeId: scope.plantId },
        {
          productionOrderId: s.productionOrderId,
          newJobOrderId: s.newJobOrderId,
          quantity: s.quantity,
          remainingQuantity: s.remainingQuantity,
        },
      );
    }
    const placementTools = [];
    for (const p of prepared) {
      if (!previousEnds.has(p.jobOrderId)) {
        if (!(await persistPlacement(tx, scope.plantId, p))) continue;
        changed.push(p.jobOrderId);
      }
      placementTools.push({
        jobOrderId: p.jobOrderId,
        previousToolId: p.previousToolId,
        selectedToolId: p.toolId,
      });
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
    await writeDraft(context, scope, [], current, 'commit');
    const revision = await advancePlanRevision(tx, scope.plantId, context.publish, changed);
    await sql`insert into planning.schedule_commit
      (scope_id,actor_id,revision,source,job_order_ids,conflicts,reason,placement_tools)
      values(${scope.plantId},${scope.owner},${revision},'draft',${changed}::uuid[],
        ${JSON.stringify(conflicts)}::jsonb,${input.reason ?? null},${JSON.stringify(placementTools)}::jsonb)`.execute(
      tx,
    );
    return { ...(await readDraft(tx, scope)), revision, placements: prepared };
  },
};
