// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { resolvePlanningSettings } from '@northmes/planning-contracts';
import {
  earliestStartOf,
  type PlanContext,
  type PlanOrder,
  releaseBy,
  releaseOf,
  type Windows,
  workBetween,
} from '@northmes/planning-domain';
import type { Transaction } from 'kysely';
import type { SettingsDatabase } from '../../core/public-api.ts';
import type { DraftTx } from './draft.service.ts';
import {
  affectedJobs,
  calendarReader,
  type Job,
  operation,
  position,
} from './precedence-conflicts.ts';
import { loadSettings } from './settings.service.ts';

type Placed = NonNullable<ReturnType<typeof position>>;

/** Search for the first instant satisfying Save's exact decimal send-ahead rule.
 * The ordinary releaseOf path enumerates pieces, which can number in the billions. */
function releaseInstant(
  order: PlanOrder,
  context: PlanContext,
  previous: Job,
  rows: Placed[],
  next: Placed,
) {
  if (!Number(previous.send_ahead_quantity))
    return releaseOf(order, next.operationId, context)?.atMs;
  const exact = {
    sendAheadQuantity: previous.send_ahead_quantity,
    rows: new Map(rows.map((row) => [row.id, row.counts])),
  };
  const released = (ms: number) => releaseBy(order, next.operationId, ms, context, exact);
  let low = Math.min(...rows.map((row) => row.placement.runStartMs));
  let high = next.placement.endMs;
  if (!released(high)) return;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (released(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

function rowWait(job: Job, previous: Job[], base: Omit<PlanContext, 'orders'>) {
  const next = position(job);
  // The saved plan has no actual start for started or finished jobs.
  if (next?.status !== 'planned' || job.planned_setup_s === null) return;
  const windows = base.availability[next.equipment];
  if (!windows?.length) return;
  const rows: Placed[] = [];
  for (const candidate of previous) {
    const row = position(candidate);
    if (!row || !base.availability[row.equipment]?.length) return;
    rows.push(row);
  }
  const first = previous[0],
    head = rows[0];
  const order: PlanOrder = {
    id: job.production_order_id,
    number: job.number,
    priority: null,
    operations: [...(first && head ? [operation(first, head)] : []), operation(job, next)],
    jobOrders: [...rows, next],
  };
  const context = { ...base, orders: [order] };
  const release = first && releaseInstant(order, context, first, rows, next);
  if (first && release === undefined) return;
  // The expansion below always covers the fence, including any closed time.
  const earliest = earliestStartOf(order, next, release, context, base.fenceMs);
  if (earliest === undefined) return;
  return workBetween(windows, earliest, next.placement.setupStartMs);
}

/** Never count a clipped interval as a complete wait. */
export async function operationWaits(
  tx: DraftTx,
  scope: { companyId: string; plantId: string },
  orderId: string,
  asOf: Date,
) {
  const result = new Map<number, number>();
  const jobs = await affectedJobs(tx, scope.plantId, [orderId], 101);
  if (!jobs.length || jobs.length > 100) return result;
  const { company, plant } = await loadSettings(
    tx as unknown as Transaction<SettingsDatabase>,
    scope,
  );
  const { values } = resolvePlanningSettings(company.overrides, plant.overrides);
  const settings = { ...values, frozenHours: values.frozenHours ?? 0 };
  const nowMs = asOf.getTime();
  const fenceMs = nowMs + settings.frozenHours * 3600000;
  const from = Math.min(fenceMs, ...jobs.map((j) => j.setup_start_at?.getTime() ?? fenceMs));
  const to = Math.max(...jobs.map((j) => j.end_at?.getTime() ?? from));
  const machines = new Set(jobs.flatMap((j) => (j.equipment_id ? [j.equipment_id] : [])));
  if (to <= from || to - from > 366 * 86400000 || machines.size > 12) return result;
  const calendars = calendarReader(tx, scope.plantId);
  const availability: Record<string, Windows> = {};
  for (const machine of machines)
    availability[machine] = await calendars.windows(machine, from, to);
  let previous: Job[] = [];
  for (const [sequence, step] of Map.groupBy(jobs, (j) => j.sequence)) {
    let total: number | undefined = 0;
    for (const job of step) {
      const wait = rowWait(job, previous, { nowMs, fenceMs, settings, availability });
      if (wait === undefined) {
        total = undefined;
        break;
      }
      total += wait;
    }
    if (total !== undefined) result.set(sequence, total);
    previous = step;
  }
  return result;
}
