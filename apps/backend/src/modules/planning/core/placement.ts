// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import { resolvePlanningSettings } from '@northmes/planning-contracts';
import { addWork, runSecondsFor, type WorkingCalendar } from '@northmes/planning-domain';
import { DomainError, type DomainErrorStatus } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import {
  assignmentsForPlanning,
  availability,
  calendarForPlanning,
  requestScope,
  type SettingsDatabase,
  toolsForPlanning,
} from '../../core/public-api.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { loadSettings } from './settings.service.ts';

interface DraftPlacement {
  equipmentId: string;
  toolId: string | null;
  setupStartAt: Date;
}

interface PlacementMove {
  jobOrderId: string;
  equipmentId: string;
  toolId?: string | null | undefined;
  setupStartAt: string;
  baseVersion: number;
}

function refusal(
  jobOrderId: string,
  code: string,
  message: string,
  status: DomainErrorStatus = HttpStatus.PRECONDITION_FAILED,
) {
  return new DomainError({ code, status, message, details: { jobOrderId } });
}

function pinned(id: string) {
  return refusal(id, 'planning.job_order.pinned', 'Unlock the operation before moving this job.');
}

function stale(id: string) {
  return refusal(
    id,
    'core.version_conflict',
    'The job changed. Reload the plan.',
    HttpStatus.CONFLICT,
  );
}

const cycleUnit = z.enum(['SECOND', 'MINUTE', 'PIECES_PER_HOUR', 'PIECES_PER_MINUTE']);

export function span(
  calendar: WorkingCalendar,
  code: string,
  start: number,
  setup: number,
  run: number,
) {
  const fourWeeks = 28 * 86400000;
  const windows = [];
  // Extend by four weeks at a time, up to two years (ADR 0025).
  for (let i = 0; i < 26; i++) {
    const from = start + i * fourWeeks;
    windows.push(...availability(calendar, code, from, from + fourWeeks));
    const whole = addWork(windows, start, setup + run);
    const setupWork = whole && addWork(windows, start, setup);
    if (whole && setupWork)
      return {
        setupStartAt: new Date(whole.startMs),
        runStartAt: new Date(setupWork.endMs),
        endAt: new Date(whole.endMs),
      };
  }
}

// A stale or locked row can stay in the draft without validating a new job version.
export async function matchesDraftStart(
  tx: Transaction<PlanningDatabase>,
  plantId: string,
  move: PlacementMove,
  stored: Date,
) {
  const start = Date.parse(move.setupStartAt);
  if (start === stored.getTime()) return true;
  if (!Number.isFinite(start) || start > stored.getTime()) return false;
  const machine = await calendarForPlanning(tx, plantId, move.equipmentId);
  if (!machine?.calendar) return false;
  const times = span(machine.calendar, machine.code, start, 0, 0);
  return times?.setupStartAt.getTime() === stored.getTime();
}

export async function preparePlacement(
  tx: Transaction<PlanningDatabase>,
  plantId: string,
  move: PlacementMove,
  action: 'review' | { previous: DraftPlacement | undefined } = 'review',
) {
  const { jobOrderId, equipmentId, baseVersion } = move;
  const start = Date.parse(move.setupStartAt);
  if (!Number.isFinite(start)) throw new BadRequestException('Choose a valid setup start.');
  const job = await tx
    .selectFrom('planning.job_order as j')
    .innerJoin(
      'planning.production_order_operation as op',
      'op.id',
      'j.production_order_operation_id',
    )
    .selectAll('op')
    .select([
      'j.status as jobStatus',
      'j.quantity as jobQuantity',
      'j.version as jobVersion',
      'j.planning_version as planningVersion',
      'j.setup_start_at',
      'j.tool_id',
    ])
    .where('j.scope_id', '=', plantId)
    .where('j.id', '=', move.jobOrderId)
    .executeTakeFirst();
  if (!job) throw new NotFoundException('Job order not found.');
  if (job.is_locked) throw pinned(jobOrderId);
  if (job.jobStatus !== 'planned')
    throw refusal(jobOrderId, 'planning.job_order.not_planned', 'Only planned jobs can move.');
  if (baseVersion > job.jobVersion || baseVersion < (job.planningVersion ?? job.jobVersion))
    throw stale(jobOrderId);
  const toolId = move.toolId === undefined ? job.tool_id : move.toolId;
  if (toolId !== job.tool_id) {
    requestScope('core.tool:read');
    requestScope('core.routing:read');
    requestScope('core.article:read');
  }
  const tool = toolId
    ? (await toolsForPlanning(tx, plantId, [job.source_operation_id], 1, toolId))[0]
    : undefined;
  if (toolId && !tool)
    throw refusal(
      jobOrderId,
      'planning.job_order.tool_unavailable',
      'Choose an active tool assigned to the operation.',
    );
  const assignments = await assignmentsForPlanning(tx, plantId, [job.source_operation_id]);
  const override = assignments.find((a) => a.equipmentId === equipmentId);
  const machine = override && (await calendarForPlanning(tx, plantId, equipmentId));
  if (!override || !machine)
    throw refusal(
      jobOrderId,
      'planning.job_order.machine_unavailable',
      'Choose a plannable machine assigned to the operation.',
    );
  const { company, plant } = await loadSettings(tx as unknown as Transaction<SettingsDatabase>, {
    companyId: machine.companyId,
    plantId,
  });
  const { values } = resolvePlanningSettings(company.overrides, plant.overrides);
  const planningFactor =
    values.planningFactorSource === 'factor'
      ? values.planningFactor
      : values.planningFactorSource === 'oeeTarget'
        ? (job.oee_target_ratio ?? 1)
        : 1;
  const unit = cycleUnit.safeParse(override.cycleTimeEntryUnit ?? job.cycle_time_entry_unit);
  const piecesPerCycle = tool?.piecesPerCycle ?? override.piecesPerCycle ?? job.pieces_per_cycle;
  const cyclesPerPiece = override.cyclesPerPiece ?? job.cycles_per_piece;
  const cycleSeconds = override.cycleTimeS ?? job.cycle_time_s;
  const value = override.cycleTimeEntryValue ?? job.cycle_time_entry_value;
  const retoolSeconds = override.retoolTimeS ?? job.retool_time_s;
  if (
    !unit.success ||
    !planningFactor ||
    planningFactor <= 0 ||
    planningFactor > 2 ||
    ![cycleSeconds, value, Number(piecesPerCycle), Number(cyclesPerPiece)].every(
      (n) => Number.isFinite(n) && n > 0,
    ) ||
    ![retoolSeconds, job.fixed_time_s].every((n) => Number.isFinite(n) && n >= 0)
  )
    throw refusal(
      jobOrderId,
      'planning.job_order.invalid_rates',
      'Check the operation rates and planning factor.',
    );
  const rates = {
    cycleSeconds,
    cycleTimeEntry: {
      unit: unit.data,
      value,
    },
    piecesPerCycle,
    cyclesPerPiece,
    planningFactor,
    retoolSeconds,
    fixedSeconds: job.fixed_time_s,
  };
  const plannedSetupS = rates.retoolSeconds + rates.fixedSeconds;
  const plannedRunS = runSecondsFor(job.jobQuantity, rates);
  const times =
    machine.calendar && span(machine.calendar, machine.code, start, plannedSetupS, plannedRunS);
  if (!times)
    throw refusal(
      jobOrderId,
      'planning.job_order.no_capacity',
      'The machine has insufficient working time in the next two years.',
    );
  const now = machine.now.getTime();
  // ADR 0089: only the same placement under today's calendar can wait for confirmation at Save.
  if (
    action !== 'review' &&
    times.setupStartAt.getTime() < now &&
    (action.previous?.equipmentId !== equipmentId ||
      action.previous.toolId !== toolId ||
      action.previous.setupStartAt.getTime() !== times.setupStartAt.getTime())
  )
    throw refusal(jobOrderId, 'planning.job_order.past', 'Choose a setup start at or after now.');
  const until = now + (values.frozenHours ?? 0) * 3600000;
  const frozenWindow = [job.setup_start_at, times.setupStartAt].some(
    (date) => date !== null && date.getTime() >= now && date.getTime() < until,
  );
  return {
    jobOrderId,
    productionOrderId: job.production_order_id,
    equipmentId,
    previousToolId: job.tool_id,
    toolId,
    baseVersion: job.jobVersion,
    ...times,
    rates: { ...rates, plannedSetupS, plannedRunS },
    frozenWindow,
  };
}

export type PreparedPlacement = Awaited<ReturnType<typeof preparePlacement>>;

/** The caller owns the plant revision lock. A no-op keeps the version and frozen rates. */
export async function persistPlacement(
  tx: Transaction<PlanningDatabase>,
  plantId: string,
  p: PreparedPlacement,
) {
  const { jobOrderId, equipmentId, setupStartAt, runStartAt, endAt, baseVersion, rates } = p;
  // biome-ignore lint/plugin/no-writes-outside-commands: only the commitScheduleChanges handler calls persistPlacement, with its transaction.
  const result = await sql<{ production_order_operation_id: string }>`update planning.job_order set
      equipment_id=${equipmentId},tool_id=${p.toolId},setup_start_at=${setupStartAt},run_start_at=${runStartAt},end_at=${endAt},
      cycle_time_s=${rates.cycleSeconds},pieces_per_cycle=${rates.piecesPerCycle},
      cycle_time_entry_value=${rates.cycleTimeEntry.value},cycle_time_entry_unit=${rates.cycleTimeEntry.unit},
      cycles_per_piece=${rates.cyclesPerPiece},retool_time_s=${rates.retoolSeconds},
      fixed_time_s=${rates.fixedSeconds},planning_factor=${rates.planningFactor},planned_run_s=${rates.plannedRunS}
    where id=${jobOrderId} and scope_id=${plantId} and version=${baseVersion} and status='planned'
      and exists (select 1 from planning.production_order_operation op
        where op.id=job_order.production_order_operation_id and op.scope_id=job_order.scope_id
          and not op.is_locked for update)
      and (equipment_id,tool_id,setup_start_at,run_start_at,end_at) is distinct from
          (${equipmentId}::uuid,${p.toolId}::uuid,${setupStartAt}::timestamptz,${runStartAt}::timestamptz,${endAt}::timestamptz)
    returning production_order_operation_id`.execute(tx);
  const changed = result.rows[0];
  if (changed) {
    // The plant revision lock serializes sibling placements. Keep started operations untouched.
    // biome-ignore lint/plugin/no-writes-outside-commands: commitScheduleChanges updates the operation in the placement transaction.
    await sql`update planning.production_order_operation op set status='planned'
      where op.id=${changed.production_order_operation_id} and op.scope_id=${plantId}
        and op.status='registered' and not exists (
          select 1 from planning.job_order j where j.production_order_operation_id=op.id
          and j.scope_id=op.scope_id and j.status<>'cancelled'
          and (j.status<>'planned' or j.equipment_id is null)
        )`.execute(tx);
    return true;
  }
  const current = await tx
    .selectFrom('planning.job_order as j')
    .innerJoin(
      'planning.production_order_operation as op',
      'op.id',
      'j.production_order_operation_id',
    )
    .select('op.is_locked')
    .where('j.id', '=', jobOrderId)
    .where('j.scope_id', '=', plantId)
    .where('j.version', '=', baseVersion)
    .where('j.status', '=', 'planned')
    .forUpdate()
    .executeTakeFirst();
  if (!current) throw stale(jobOrderId);
  if (current.is_locked) throw pinned(jobOrderId);
  return false;
}
