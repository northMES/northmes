// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import { type draftSplits, resolvePlanningSettings } from '@northmes/planning-contracts';
import { runSecondsFor } from '@northmes/planning-domain';
import { DomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import { calendarForPlanning, type SettingsDatabase } from '../../core/public-api.ts';
import { conflict, type DraftTx } from './draft.service.ts';
import { type PreparedPlacement, span } from './placement.ts';
import { loadSettings } from './settings.service.ts';

type Split = z.output<typeof draftSplits>[number];

export async function splitSource(tx: DraftTx, plant: string, split: Split) {
  const { jobOrderId, quantity, baseVersion, newJobOrderId } = split;
  const job = await tx
    .selectFrom('planning.job_order_detail as j')
    .innerJoin('planning.job_order as source', 'source.id', 'j.id')
    .innerJoin(
      'planning.production_order_operation as op',
      'op.id',
      'j.production_order_operation_id',
    )
    .selectAll('j')
    .select([
      'op.is_locked',
      'source.planning_version',
      sql<string>`j.quantity - ${quantity}::numeric`.as('remaining'),
      sql<boolean>`j.quantity > ${quantity}::numeric`.as('valid'),
      sql<boolean>`exists(select 1 from planning.job_order where scope_id=${plant} and id=${newJobOrderId})`.as(
        'taken',
      ),
    ])
    .where('j.scope_id', '=', plant)
    .where('j.id', '=', jobOrderId)
    .executeTakeFirst();
  if (!job) throw new NotFoundException('Job order not found.');
  function refuse(code: string, message: string) {
    return new DomainError({ code, message, status: HttpStatus.CONFLICT, details: { jobOrderId } });
  }
  if (job.is_locked)
    throw refuse('planning.job_order.pinned', 'Unlock the operation before splitting this job.');
  if (job.status !== 'planned')
    throw refuse('planning.job_order.not_planned', 'Only planned jobs can split.');
  if (baseVersion > job.version || baseVersion < (job.planning_version ?? job.version))
    throw refuse('core.version_conflict', 'The job changed. Reload the plan.');
  if (!job.valid)
    throw refuse(
      'planning.job_order.invalid_quantity',
      'Leave a positive quantity on the source job.',
    );
  if (job.taken) throw refuse('planning.job_order.id_taken', 'Choose a new job ID.');
  return job;
}

export async function prepareSplit(tx: DraftTx, plantId: string, split: Split) {
  const job = await splitSource(tx, plantId, split);
  const result = {
    jobOrderId: job.id,
    baseVersion: job.version,
    productionOrderId: job.production_order_id,
    operationId: job.production_order_operation_id,
    newJobOrderId: split.newJobOrderId,
    quantity: split.quantity,
    remainingQuantity: job.remaining,
  };
  const equipmentId = job.equipment_id;
  const rates = job.frozen_rates;
  if (!equipmentId || !rates || !job.setup_start_at || !job.run_start_at || !job.end_at)
    return { ...result, placement: null };
  const machine = await calendarForPlanning(tx, plantId, equipmentId);
  const plannedRunS = runSecondsFor(job.remaining, rates);
  const plannedSetupS = rates.retoolSeconds + rates.fixedSeconds;
  const start = job.setup_start_at.getTime();
  const times =
    machine?.calendar && span(machine.calendar, machine.code, start, plannedSetupS, plannedRunS);
  if (
    !times ||
    times.setupStartAt.getTime() !== start ||
    times.runStartAt.getTime() !== job.run_start_at.getTime()
  )
    throw new DomainError({
      code: 'planning.job_order.no_capacity',
      status: HttpStatus.CONFLICT,
      message: 'The calendar no longer supports this setup. Reschedule before splitting.',
      details: { jobOrderId: job.id },
    });
  const { company, plant } = await loadSettings(tx as unknown as Transaction<SettingsDatabase>, {
    companyId: machine.companyId,
    plantId,
  });
  const { values } = resolvePlanningSettings(company.overrides, plant.overrides);
  const now = machine.now.getTime();
  const placement = {
    jobOrderId: job.id,
    baseVersion: job.version,
    productionOrderId: job.production_order_id,
    equipmentId,
    previousToolId: job.tool_id,
    toolId: job.tool_id,
    ...times,
    rates: { ...rates, plannedRunS, plannedSetupS },
    frozenWindow: start >= now && start < now + (values.frozenHours ?? 0) * 3600000,
  } satisfies PreparedPlacement;
  return { ...result, placement, previousEnd: job.end_at };
}

type PreparedSplit = Awaited<ReturnType<typeof prepareSplit>>;

/** Stage both rows in the command transaction so precedence sees the unplaced sibling. */
export async function persistSplit(tx: DraftTx, plant: string, s: PreparedSplit) {
  // biome-ignore lint/plugin/no-writes-outside-commands: only the commitScheduleChanges handler calls persistSplit, with its transaction.
  const changed = await sql`update planning.job_order set quantity=${s.remainingQuantity},
      planned_run_s=${s.placement?.rates.plannedRunS ?? null},end_at=${s.placement?.endAt.toISOString() ?? null}
    where id=${s.jobOrderId} and scope_id=${plant} and version=${s.baseVersion} and status='planned'
      and exists(select 1 from planning.production_order_operation op
        where op.id=job_order.production_order_operation_id and op.scope_id=job_order.scope_id
        and not op.is_locked for update)
    returning id`.execute(tx);
  if (!changed.rows.length) throw conflict('schedule_conflict', [s.jobOrderId]);
  const created =
    // biome-ignore lint/plugin/no-writes-outside-commands: commitScheduleChanges creates the split in the transaction that shortened the source.
    await sql`insert into planning.job_order(id,scope_id,production_order_operation_id,quantity,split_number)
    select ${s.newJobOrderId},${plant},${s.operationId},${s.quantity},coalesce(max(split_number),1)+1
      from planning.job_order where production_order_operation_id=${s.operationId} and scope_id=${plant}
    on conflict(id) do nothing returning id`.execute(tx);
  if (!created.rows.length) throw conflict('schedule_conflict', [s.jobOrderId]);
  // biome-ignore lint/plugin/no-writes-outside-commands: commitScheduleChanges resets the operation in the split transaction.
  await sql`update planning.production_order_operation set status='registered'
    where scope_id=${plant} and id=${s.operationId} and status='planned'`.execute(tx);
}
