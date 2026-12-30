// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { resolvePlanningSettings } from '@northmes/planning-contracts';
import {
  availabilityOf,
  clipWindows,
  lastPieceMinEnd,
  normalizeWindows,
  type PlanContext,
  type PlanJobOrder,
  type PlanOperation,
  type PlanOrder,
  releaseBy,
  type Windows,
} from '@northmes/planning-domain';
import type { Transaction } from 'kysely';
import { calendarForPlanning, type SettingsDatabase } from '../../core/public-api.ts';
import type { DraftTx } from './draft.service.ts';
import type { PreparedPlacement } from './placement.ts';
import { loadSettings } from './settings.service.ts';

export function affectedJobs(
  tx: DraftTx,
  plant: string,
  orderIds: readonly string[],
  limit?: number,
) {
  const query = tx
    .selectFrom('planning.job_order_detail as j')
    .innerJoin(
      'planning.production_order_operation as op',
      'op.id',
      'j.production_order_operation_id',
    )
    .innerJoin('planning.production_order as po', 'po.id', 'op.production_order_id')
    .select([
      'j.id',
      'j.status',
      'j.equipment_id',
      'j.tool_id',
      'j.setup_start_at',
      'j.run_start_at',
      'j.end_at',
      'j.frozen_rates',
      'j.planned_setup_s',
      'j.planned_run_s',
      'j.quantity',
      'op.id as operationId',
      'op.production_order_id',
      'op.display_number',
      'op.sequence',
      'op.quantity as operationQuantity',
      'op.send_ahead_quantity',
      'op.lead_time_s',
      'po.number',
    ])
    .where('j.scope_id', '=', plant)
    .where('j.status', '!=', 'cancelled')
    .where('op.production_order_id', 'in', orderIds)
    .orderBy('op.production_order_id')
    .orderBy('op.sequence')
    .orderBy('j.id');
  return (limit === undefined ? query : query.limit(limit)).execute();
}

export type Job = Awaited<ReturnType<typeof affectedJobs>>[number];

export function position(job: Job, proposed?: PreparedPlacement) {
  // persistPlacement keeps frozen rates for an unchanged machine and interval.
  const unchanged =
    proposed &&
    proposed.equipmentId === job.equipment_id &&
    proposed.toolId === job.tool_id &&
    proposed.setupStartAt.getTime() === job.setup_start_at?.getTime() &&
    proposed.runStartAt.getTime() === job.run_start_at?.getTime() &&
    proposed.endAt.getTime() === job.end_at?.getTime();
  const move = unchanged ? undefined : proposed;
  const rates = move?.rates ?? job.frozen_rates;
  const equipment = move?.equipmentId ?? job.equipment_id;
  const start = move?.setupStartAt ?? job.setup_start_at;
  const run = move?.runStartAt ?? job.run_start_at;
  const end = move?.endAt ?? job.end_at;
  if (!rates || !equipment || !start || !run || !end) return;
  const placed = {
    id: job.id,
    operationId: job.operationId,
    displayNumber: job.display_number,
    quantity: Number(job.quantity),
    equipment,
    status:
      job.status === 'planned' ? 'planned' : job.status === 'finished' ? 'finished' : 'started',
    placement: { setupStartMs: start.getTime(), runStartMs: run.getTime(), endMs: end.getTime() },
    plannedSetupS: move?.rates.plannedSetupS ?? job.planned_setup_s ?? 0,
    plannedRunS: move?.rates.plannedRunS ?? job.planned_run_s ?? 0,
    rates: {
      ...rates,
      piecesPerCycle: Number(rates.piecesPerCycle),
      cyclesPerPiece: Number(rates.cyclesPerPiece),
    },
  } satisfies PlanJobOrder;
  return {
    ...placed,
    counts: {
      quantity: job.quantity,
      piecesPerCycle: rates.piecesPerCycle,
      cyclesPerPiece: rates.cyclesPerPiece,
    },
  };
}

type Placed = NonNullable<ReturnType<typeof position>>;

export function operation(job: Job, row: Placed): PlanOperation {
  return {
    id: job.operationId,
    displayNumber: job.display_number,
    sequence: job.sequence,
    quantity: Number(job.operationQuantity),
    leadTimeS: job.lead_time_s,
    sendAheadQuantity: Number(job.send_ahead_quantity),
    rates: row.rates,
    isLocked: false,
    allowedEquipment: [row.equipment],
  };
}

/** Cache the four-week calendar expansions for this save. Two placements
 * can be years apart, but a single placement spans at most 26 chunks. */
export function calendarReader(tx: DraftTx, plantId: string) {
  const machines = new Map<string, Awaited<ReturnType<typeof calendarForPlanning>>>();
  const chunks = new Map<string, Windows>();
  const chunkMs = 28 * 86_400_000;
  async function machine(id: string) {
    if (!machines.has(id)) machines.set(id, await calendarForPlanning(tx, plantId, id));
    return machines.get(id);
  }
  async function windows(id: string, from: number, until: number) {
    const equipment = await machine(id);
    if (!equipment?.calendar) return [];
    const to = Math.min(until, from + 26 * chunkMs);
    const result = [];
    for (let start = Math.floor(from / chunkMs) * chunkMs; start < to; start += chunkMs) {
      const key = `${id}:${start}`;
      let chunk = chunks.get(key);
      if (!chunk) {
        chunk = availabilityOf(equipment.calendar, equipment.code, start, start + chunkMs);
        chunks.set(key, chunk);
      }
      result.push(...clipWindows(chunk, from, to));
    }
    return result;
  }
  return { machine, windows };
}

/** Project each adjacent link with all predecessor rows and one successor. Split
 * successors may have different calendars, so each needs its own release. */
async function blockingJob(
  previous: Job[],
  job: Job,
  next: Placed,
  moved: Map<string, PreparedPlacement>,
  calendars: ReturnType<typeof calendarReader>,
  base: Pick<PlanContext, 'nowMs' | 'fenceMs' | 'settings'>,
) {
  const predecessors: Placed[] = [];
  for (const candidate of previous) {
    const row = position(candidate, moved.get(candidate.id));
    if (!row) return candidate.id;
    predecessors.push(row);
  }
  const first = previous[0],
    head = predecessors[0];
  if (!first || !head) return;
  const latest = predecessors.reduce((a, b) => (a.placement.endMs >= b.placement.endMs ? a : b));
  const end = next.placement.endMs;
  if (end <= latest.placement.endMs) return latest.id;
  const earlier = operation(first, head),
    later = operation(job, next);
  const order: PlanOrder = {
    id: job.production_order_id,
    number: job.number,
    priority: null,
    operations: [earlier, later],
    jobOrders: [...predecessors, next],
  };
  const availability: Record<string, Windows> = {};
  async function include(id: string, from: number, to: number) {
    const windows = await calendars.windows(id, from, to);
    availability[id] = normalizeWindows([...(availability[id] ?? []), ...windows]);
  }
  if (earlier.sendAheadQuantity > 0) {
    for (const row of predecessors) {
      await include(row.equipment, row.placement.runStartMs, row.placement.endMs);
      if (base.settings.leadTimeBasis === 'working')
        await include(next.equipment, row.placement.runStartMs, end);
    }
  }
  const elapsed = base.settings.leadTimeBasis === 'elapsed' ? later.leadTimeS * 1000 : 0;
  await include(next.equipment, latest.placement.endMs + elapsed, end);
  const context: PlanContext = { ...base, availability, orders: [order] };
  const start = base.settings.retoolOverlapsLeadTime
    ? next.placement.runStartMs
    : next.placement.setupStartMs;
  if (
    !releaseBy(order, next.operationId, start, context, {
      sendAheadQuantity: first.send_ahead_quantity,
      rows: new Map(predecessors.map((row) => [row.id, row.counts])),
    })
  )
    return latest.id;
  const last = lastPieceMinEnd(order, next, context);
  if (last === undefined || end < last) return latest.id;
}

export async function precedenceConflicts(
  tx: DraftTx,
  plantId: string,
  moves: PreparedPlacement[],
  limit: number,
) {
  const conflicts: { kind: string; jobOrderId: string; otherId: string }[] = [];
  const initial = moves[0];
  if (!initial) return conflicts;
  const moved = new Map(moves.map((move) => [move.jobOrderId, move]));
  const jobs = await affectedJobs(tx, plantId, [
    ...new Set(moves.map((move) => move.productionOrderId)),
  ]);
  const orders = Map.groupBy(jobs, (job) => job.production_order_id);
  const calendars = calendarReader(tx, plantId);
  const machine = await calendars.machine(initial.equipmentId);
  if (!machine) throw new NotFoundException('The machine is no longer available.');
  const { company, plant } = await loadSettings(tx as unknown as Transaction<SettingsDatabase>, {
    companyId: machine.companyId,
    plantId,
  });
  const { values } = resolvePlanningSettings(company.overrides, plant.overrides);
  const settings = { ...values, frozenHours: values.frozenHours ?? 0 };
  const nowMs = machine.now.getTime();
  const base = { settings, nowMs, fenceMs: nowMs + settings.frozenHours * 3600000 };
  for (const rows of orders.values()) {
    const steps = Array.from(Map.groupBy(rows, (row) => row.operationId).values());
    for (const [index, step] of steps.entries()) {
      const previous = steps[index - 1];
      if (!previous) continue;
      const changed = previous.find((job) => moved.has(job.id));
      for (const job of step) {
        const move = moved.get(job.id);
        const target = move?.jobOrderId ?? changed?.id;
        if (!target) continue;
        const next = position(job, move);
        if (!next) continue;
        const blocker = await blockingJob(previous, job, next, moved, calendars, base);
        if (blocker)
          conflicts.push({
            kind: 'PRECEDENCE',
            jobOrderId: target,
            otherId: move ? blocker : job.id,
          });
        if (conflicts.length >= limit) return conflicts;
      }
    }
  }
  return conflicts;
}
