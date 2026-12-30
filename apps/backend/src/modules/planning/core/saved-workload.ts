// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, HttpStatus } from '@nestjs/common';
import {
  availabilityOf,
  isoWeekBuckets,
  monthBuckets,
  productionDayBuckets,
  resolveLocalDateTime,
  shiftWorkload,
  type Windows,
  type WorkloadBucket,
  workload,
} from '@northmes/planning-domain';
import { DomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import { workloadCalendars, workloadDeviations } from '../../core/public-api.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';

function oversized(): never {
  throw new DomainError({
    code: 'planning.workload_limit',
    status: HttpStatus.BAD_REQUEST,
    message: 'Choose fewer machines or a shorter workload range.',
  });
}

export async function savedWorkload(
  tx: Transaction<PlanningDatabase>,
  plant: string,
  input: {
    from: Date;
    to: Date;
    bucket: 'shift' | 'productionDay' | 'isoWeek' | 'month';
    equipmentIds?: string[] | null | undefined;
  },
) {
  const { machines, calendars } = await workloadCalendars(tx, plant, input.equipmentIds, oversized);
  if (!machines.length) return [];
  const base = calendars.find((c) => c.isDefault);
  if (!base) throw new BadRequestException('Confirm plant working hours.');
  const { timeZone, productionDayStart } = base;
  const fromMs = input.from.getTime();
  const toMs = input.to.getTime();
  const buckets =
    input.bucket === 'shift'
      ? undefined
      : { productionDay: productionDayBuckets, isoWeek: isoWeekBuckets, month: monthBuckets }[
          input.bucket
        ]({ timeZone, productionDayStart, fromMs, toMs });
  if (buckets && buckets.length * machines.length > 5000) oversized();
  const byId = new Map(machines.map((m) => [m.id, { ...m, fromMs, toMs }]));
  const rows = await tx
    .selectFrom('planning.job_order_detail')
    .where('scope_id', '=', plant)
    .where('status', '!=', 'cancelled')
    .where('equipment_id', 'in', [...byId.keys()])
    .where('setup_start_at', '<', sql<Date>`${input.to.toISOString()}::timestamptz`)
    .where('end_at', '>', sql<Date>`${input.from.toISOString()}::timestamptz`)
    .select([
      'id',
      'display_number',
      'equipment_id',
      'setup_start_at',
      'run_start_at',
      'end_at',
      'planned_setup_s',
      'planned_run_s',
    ])
    .limit(5001)
    .execute();
  if (rows.length > 5000 || (buckets && rows.length * buckets.length > 100000)) oversized();
  const jobOrders = rows.map((row) => {
    const machine = row.equipment_id && byId.get(row.equipment_id);
    if (
      !machine ||
      !row.setup_start_at ||
      !row.run_start_at ||
      !row.end_at ||
      row.planned_setup_s == null ||
      row.planned_run_s == null
    )
      throw new Error('Incomplete saved placement.');
    const placement = {
      setupStartMs: row.setup_start_at.getTime(),
      runStartMs: row.run_start_at.getTime(),
      endMs: row.end_at.getTime(),
    };
    // Expand the entire placement. Clipping it first would restart setup at
    // the left edge and count work beyond the right edge as overload.
    machine.fromMs = Math.min(machine.fromMs, placement.setupStartMs);
    machine.toMs = Math.max(machine.toMs, placement.endMs);
    return {
      id: row.id,
      displayNumber: row.display_number,
      equipment: machine.code,
      placement,
      plannedSetupS: row.planned_setup_s,
      plannedRunS: row.planned_run_s,
    };
  });
  const patterns = new Map(calendars.map((c) => [c.id, c]));
  const ids = new Map(machines.map((m) => [m.code, m.id]));
  const availability: Record<string, Windows> = Object.create(null);
  let days = 0;
  const common = new Map<string, Windows>();
  const spans = [...byId.values()];
  const deviations = await workloadDeviations(
    tx,
    plant,
    timeZone,
    Math.min(...spans.map((m) => m.fromMs)),
    Math.max(...spans.map((m) => m.toMs)),
  );
  if (deviations.length > 500) oversized();
  const timed = deviations.map((d) => ({
    d,
    start: resolveLocalDateTime(timeZone, d.startsLocal),
    end: resolveLocalDateTime(timeZone, d.endsLocal),
  }));
  for (const machine of byId.values()) {
    const calendar = patterns.get(machine.calendarId ?? base.id);
    if (!calendar) throw new Error('Missing machine calendar.');
    const key = `${calendar.id}:${machine.fromMs}:${machine.toMs}`;
    const relevant = timed.flatMap(({ d, start, end }) =>
      start < machine.toMs &&
      end > machine.fromMs &&
      (!d.equipment || d.equipment.includes(machine.id))
        ? [d]
        : [],
    );
    const shared = relevant.every((d) => !d.equipment);
    let windows = shared ? common.get(key) : undefined;
    if (!windows) {
      days += Math.ceil((machine.toMs - machine.fromMs) / 86400000);
      if (days > 10000) oversized();
      windows = availabilityOf(
        { ...calendar, deviations: relevant },
        machine.id,
        machine.fromMs,
        machine.toMs,
      );
      if (shared) common.set(key, windows);
    }
    availability[machine.code] = windows;
  }
  const cells: WorkloadBucket[] = [];
  if (buckets) cells.push(...workload({ availability, orders: [{ jobOrders }] }, buckets));
  else {
    let pairs = 0;
    let count = 0;
    for (const [id, group] of Map.groupBy(machines, (m) => m.calendarId ?? base.id)) {
      const calendar = patterns.get(id);
      if (!calendar) throw new Error('Missing machine calendar.');
      const windows = Object.fromEntries(group.map((m) => [m.code, availability[m.code] ?? []]));
      const jobs = jobOrders.filter((j) => Object.hasOwn(windows, j.equipment));
      cells.push(
        ...shiftWorkload(
          { availability: windows, orders: [{ jobOrders: jobs }] },
          { ...calendar, deviations },
          productionDayStart,
          { fromMs, toMs },
          {
            equipmentIds: ids,
            checkCount(buckets, machineCount, jobCount) {
              count += machineCount * buckets;
              pairs += jobCount * buckets;
              if (count > 5000 || pairs > 100000) oversized();
            },
          },
        ),
      );
    }
  }
  return cells.map((row) => ({
    ...row,
    equipmentId: ids.get(row.equipment),
    from: new Date(row.fromMs),
    to: new Date(row.toMs),
  }));
}
