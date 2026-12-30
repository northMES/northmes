// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The buckets of the workload lanes (plan 18, The workload lane): the bucket kind the zoom level
// sets, the workload of the plan with the draft in those buckets, and the workload while a move
// is previewed, recomputed for the machines the move and its cascade touch.
import { formatPlantTime } from '@northmes/contracts/format';
import {
  type Bucket,
  isoWeekBuckets,
  monthBuckets,
  type PlanContext,
  productionDayBuckets,
  shiftBuckets,
  subtractWindows,
  type WorkloadBucket,
  workBetween,
  workload,
} from '@northmes/planning-domain';
import { planContextOf } from './gantt-analysis.ts';
import type { GanttSnapshot, ZoomLevel } from './gantt-data.ts';
import type { MovePreview } from './screens/gantt/gantt-move.ts';
import { workingCalendarOf } from './timeline/availability-shading.ts';
import { type BucketKind, plantDateOf, type TimeRange, zoomLevels } from './timeline/time-scale.ts';

const day = 86_400_000;

const laneContexts = new WeakMap<GanttSnapshot, Map<string, PlanContext>>();

/**
 * The plan context the lanes read, built once per plan with the draft and range: its availability
 * covers the range and the 31 days on each side, so a bucket the range edge cuts, a week that
 * starts before a Quarter's first of the month or a month around a range, keeps its working time.
 * The context of a move, laid from now to the fence, need not.
 */
function laneContextOf(snapshot: GanttSnapshot, range: TimeRange): PlanContext {
  let byRange = laneContexts.get(snapshot);
  if (byRange === undefined) {
    byRange = new Map();
    laneContexts.set(snapshot, byRange);
  }
  const key = `${range.fromMs} ${range.toMs}`;
  let context = byRange.get(key);
  if (context === undefined) {
    context = planContextOf(snapshot, {
      fromMs: range.fromMs - 31 * day,
      toMs: range.toMs + 31 * day,
    });
    byRange.set(key, context);
  }
  return context;
}

/**
 * A week or month the range edge cuts keeps its values. The lane draws only the part in the range.
 */
function bucketsOf(kind: 'isoWeek' | 'month', snapshot: GanttSnapshot, range: TimeRange): Bucket[] {
  const { timeZone } = snapshot.plant;
  const margin = kind === 'isoWeek' ? 7 * day : 31 * day;
  const fromMs = range.fromMs - margin;
  const toMs = range.toMs + margin;
  const all =
    kind === 'isoWeek'
      ? isoWeekBuckets({ timeZone, fromMs, toMs })
      : monthBuckets({ timeZone, fromMs, toMs });
  return all.filter((bucket) => bucket.toMs > range.fromMs && bucket.fromMs < range.toMs);
}

/** A calendar change can leave a committed job wholly outside every shift. Workload
 * charges its overload at setup start. Keep the closed gap containing that instant,
 * bounded by production days so scrolling cannot change its span. */
function closedGaps(
  context: PlanContext,
  shifts: readonly Bucket[],
  range: TimeRange,
  { timeZone, productionDayStart }: GanttSnapshot['plant'],
) {
  const starts: number[] = [];
  for (const order of context.orders) {
    for (const row of order.jobOrders) {
      if (!row.placement || !row.equipment) continue;
      const windows = context.availability[row.equipment];
      if (!windows) continue;
      const { setupStartMs, endMs } = row.placement;
      if (setupStartMs < range.fromMs || setupStartMs >= range.toMs) continue;
      if (workBetween(windows, setupStartMs, endMs) === 0) starts.push(setupStartMs);
    }
  }
  if (!starts.length) return [];
  const dates = productionDayBuckets({ timeZone, productionDayStart, ...range });
  return dates.flatMap((date) =>
    subtractWindows([date], shifts)
      .filter(({ fromMs, toMs }) => starts.some((start) => start >= fromMs && start < toMs))
      .map(({ fromMs, toMs }) => ({
        fromMs,
        toMs,
        label: `${plantDateOf(fromMs, timeZone)} ${formatPlantTime(fromMs, timeZone)} to ${formatPlantTime(toMs, timeZone)} closed`,
      })),
  );
}

export type { BucketKind };

/**
 * The bucket of a zoom level (ADR 0089, the ladder): Quarter hours, Hours and Day by shift, Week
 * by production day, 4 weeks and Quarter by ISO week, Year by month.
 */
export function bucketKindOf(zoom: ZoomLevel): BucketKind {
  return zoomLevels[zoom].bucket;
}

/** Machines that inherit the plant calendar share one group. Each override uses
 * the same versions array for all machines assigned to that calendar. */
function calendarGroups(snapshot: GanttSnapshot, context: PlanContext, touched?: Set<string>) {
  const machines = Object.entries(context.availability).filter(
    ([code]) => !touched || touched.has(code),
  );
  const groups = Map.groupBy(machines, ([code]) => snapshot.calendar.machineVersions?.get(code));
  return [...groups.values()].map((entries) => ({
    ...context,
    availability: Object.fromEntries(entries),
  }));
}

/**
 * The workload of the plan with the draft applied, per machine and bucket of the zoom level. By
 * production day it is the snapshot's analysis; by shift, ISO week and month the same domain function
 * runs over the buckets of the range.
 */
export function workloadOf(
  snapshot: GanttSnapshot,
  zoom: ZoomLevel,
  range: TimeRange,
): readonly WorkloadBucket[] {
  const kind = bucketKindOf(zoom);
  if (kind === 'productionDay') return snapshot.analysis.workload;
  const context = laneContextOf(snapshot, range);
  if (kind !== 'shift') return workload(context, bucketsOf(kind, snapshot, range));

  return calendarGroups(snapshot, context).flatMap((group) => {
    const [representative] = Object.keys(group.availability);
    const { timeZone } = snapshot.plant;
    const calendar = workingCalendarOf(snapshot.calendar, timeZone, representative);
    // A shift or local day of overtime can exceed 24 hours when the clocks go back.
    const expanded = { fromMs: range.fromMs - 2 * day, toMs: range.toMs + 2 * day };
    const shifts = shiftBuckets(calendar, expanded.fromMs, expanded.toMs);
    const gaps = closedGaps(group, shifts, expanded, snapshot.plant);
    const buckets = [...shifts, ...gaps]
      .filter((bucket) => bucket.toMs > range.fromMs && bucket.fromMs < range.toMs)
      .sort((a, b) => a.fromMs - b.fromMs);
    const cells = workload(group, buckets);
    if (!gaps.length) return cells;
    const closed = new Set(gaps.map((gap) => gap.fromMs));
    return cells.filter((cell) => !closed.has(cell.fromMs) || cell.overloadS > 0);
  });
}

/**
 * The workload while a move is previewed (plan 18: the lane follows the draft in the drag
 * preview's frame): on the machines the moved row leaves and enters and the machines of the rows
 * the cascade carries, the buckets the old and the new spans overlap are computed again with the
 * preview's spans; every other bucket stays the same object. A preview of a move that does not
 * happen, refused or past the horizon, leaves the workload as it is.
 */
export function withMovePreview(
  snapshot: GanttSnapshot,
  buckets: readonly WorkloadBucket[],
  preview: MovePreview,
  range: TimeRange,
): readonly WorkloadBucket[] {
  if (preview.reason === undefined) return buckets;
  const context = laneContextOf(snapshot, range);
  const spans = new Map([[preview.jobOrderId, preview.span], ...preview.ghosts]);
  const touched = new Set<string>([preview.equipment]);
  // The time the old and the new spans cover, where the load changes.
  let changedFromMs = Number.POSITIVE_INFINITY;
  let changedToMs = Number.NEGATIVE_INFINITY;
  const cover = (span: { readonly setupStartMs: number; readonly endMs: number }) => {
    changedFromMs = Math.min(changedFromMs, span.setupStartMs);
    changedToMs = Math.max(changedToMs, span.endMs);
  };
  const orders = context.orders.map((order) => {
    if (!order.jobOrders.some((row) => spans.has(row.id))) return order;
    return {
      ...order,
      jobOrders: order.jobOrders.map((row) => {
        const span = spans.get(row.id);
        if (span === undefined) return row;
        if (row.equipment !== undefined) touched.add(row.equipment);
        if (row.placement !== undefined) cover(row.placement);
        cover(span);
        const equipment = row.id === preview.jobOrderId ? preview.equipment : row.equipment;
        return { ...row, ...(equipment !== undefined && { equipment }), placement: span };
      }),
    };
  });
  const changed = Map.groupBy(
    buckets.filter(
      (cell) =>
        touched.has(cell.equipment) && cell.toMs > changedFromMs && cell.fromMs < changedToMs,
    ),
    (cell) => cell.equipment,
  );
  const again = new Map<string, WorkloadBucket>();
  for (const group of calendarGroups(snapshot, { ...context, orders }, touched)) {
    // Closed gaps can differ even within one calendar. Include each affected span once.
    const spansOfBuckets = new Map<number, Bucket>();
    for (const code of Object.keys(group.availability)) {
      for (const { fromMs, toMs, label } of changed.get(code) ?? []) {
        spansOfBuckets.set(fromMs, { fromMs, toMs, label });
      }
    }
    if (!spansOfBuckets.size) continue;
    for (const cell of workload(group, [...spansOfBuckets.values()])) {
      again.set(`${cell.equipment} ${cell.fromMs}`, cell);
    }
  }
  return buckets.map((cell) => again.get(`${cell.equipment} ${cell.fromMs}`) ?? cell);
}
