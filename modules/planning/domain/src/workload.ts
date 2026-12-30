// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// Workload per machine and bucket (plan 18, Workload): available working seconds from the
// calendar, the seconds loaded by job orders with their setup and run split, the free time, the
// utilization and the overload. The browser computes it over the loaded range, the draft included;
// the server computes the plant-wide table with the same function.
import { formatPlantTime } from '@northmes/contracts/format';
import { Temporal } from 'temporal-polyfill';
import {
  resolveLocalDateTime,
  resolveWallClock,
  shiftsOn,
  type WorkingCalendar,
} from './calendar/calendar.ts';
import {
  addWork,
  subtractWindows,
  type Window,
  type Windows,
  workBetween,
} from './calendar/windows.ts';
import { compareCodeUnits, type PlanContext, type PlanJobOrder } from './plan-context.ts';

type WorkloadJob = Pick<
  PlanJobOrder,
  'id' | 'displayNumber' | 'equipment' | 'placement' | 'plannedSetupS' | 'plannedRunS'
>;
type WorkloadPlan = Pick<
  PlanContext,
  'availability' | 'coverageFromMs' | 'coverageToMs' | 'workloadHistory'
> & {
  readonly orders: readonly { readonly jobOrders: readonly WorkloadJob[] }[];
};

/** One cell of the workload lane: a production day, a shift, an ISO week or a month, [fromMs, toMs). */
export interface Bucket {
  /** The bucket's name: a plant date, "2026-11-02 06:00 to 15:00", "2026-W45" or "2026-11". */
  readonly label: string;
  readonly fromMs: number;
  readonly toMs: number;
}

export interface WorkloadItem {
  /** The job order's display number. */
  readonly jobOrder: string;
  readonly seconds: number;
}

export interface WorkloadBucket extends Bucket {
  readonly equipment: string;
  /** The load omits a job with unknown earlier work. Withhold this bucket and any totals. */
  readonly historyUnavailable?: true;
  readonly availableS: number;
  /** The working seconds the job orders on the machine lay in the bucket, overlapping rows counted twice. */
  readonly loadedS: number;
  readonly setupS: number;
  readonly runS: number;
  /** The working time still open in the bucket. */
  readonly freeS: number;
  /** Loaded over available as a permille integer; null when the bucket is closed. */
  readonly utilizationPermille: number | null;
  /** Load above availability, plus work laid in closed time. */
  readonly overloadS: number;
  readonly items: readonly WorkloadItem[];
}

function clockOf(clock: string): Temporal.PlainTime {
  return Temporal.PlainTime.from(clock);
}

function localDateOf(epochMs: number, timeZone: string): Temporal.PlainDate {
  return Temporal.Instant.fromEpochMilliseconds(epochMs).toZonedDateTimeISO(timeZone).toPlainDate();
}

function atLocal(timeZone: string, date: Temporal.PlainDate, time: Temporal.PlainTime): number {
  return date.toZonedDateTime({ timeZone, plainTime: time }).epochMilliseconds;
}

/** Buckets clipped to a range, empty ones dropped. */
function clipped(buckets: readonly Bucket[], fromMs: number, toMs: number): Bucket[] {
  return buckets
    .map((bucket) => ({
      ...bucket,
      fromMs: Math.max(bucket.fromMs, fromMs),
      toMs: Math.min(bucket.toMs, toMs),
    }))
    .filter((bucket) => bucket.toMs > bucket.fromMs);
}

/**
 * One bucket per production day overlapping a range (ADR 0025): the day starts at the plant's
 * production day start on the wall clock, and is labelled with its date.
 */
export function productionDayBuckets(input: {
  readonly timeZone: string;
  readonly productionDayStart: string;
  readonly fromMs: number;
  readonly toMs: number;
}): Bucket[] {
  const { timeZone, fromMs, toMs } = input;
  const start = clockOf(input.productionDayStart);
  const buckets: Bucket[] = [];
  let date = localDateOf(fromMs, timeZone).subtract({ days: 1 });
  for (;;) {
    const dayFromMs = resolveWallClock(timeZone, date, start);
    if (dayFromMs >= toMs) break;
    const dayToMs = resolveWallClock(timeZone, date.add({ days: 1 }), start);
    if (dayToMs > fromMs)
      buckets.push({ label: date.toString(), fromMs: dayFromMs, toMs: dayToMs });
    date = date.add({ days: 1 });
  }
  return clipped(buckets, fromMs, toMs);
}

/** One bucket per ISO week overlapping a range, from Monday 00:00 on the wall clock, labelled "2026-W45". */
export function isoWeekBuckets(input: {
  readonly timeZone: string;
  readonly fromMs: number;
  readonly toMs: number;
}): Bucket[] {
  const { timeZone, fromMs, toMs } = input;
  const midnight = Temporal.PlainTime.from('00:00');
  const buckets: Bucket[] = [];
  let monday = localDateOf(fromMs, timeZone);
  monday = monday.subtract({ days: monday.dayOfWeek - 1 });
  for (;;) {
    const weekFromMs = atLocal(timeZone, monday, midnight);
    if (weekFromMs >= toMs) break;
    const next = monday.add({ weeks: 1 });
    const weekToMs = atLocal(timeZone, next, midnight);
    if (weekToMs > fromMs) {
      const week = String(monday.weekOfYear ?? 0).padStart(2, '0');
      buckets.push({
        label: `${monday.yearOfWeek ?? monday.year}-W${week}`,
        fromMs: weekFromMs,
        toMs: weekToMs,
      });
    }
    monday = next;
  }
  return clipped(buckets, fromMs, toMs);
}

/** One bucket per calendar month overlapping a range, from the first at 00:00 on the wall clock, labelled "2026-11". */
export function monthBuckets(input: {
  readonly timeZone: string;
  readonly fromMs: number;
  readonly toMs: number;
}): Bucket[] {
  const { timeZone, fromMs, toMs } = input;
  const midnight = Temporal.PlainTime.from('00:00');
  const buckets: Bucket[] = [];
  let first = localDateOf(fromMs, timeZone).with({ day: 1 });
  for (;;) {
    const monthFromMs = atLocal(timeZone, first, midnight);
    if (monthFromMs >= toMs) break;
    const next = first.add({ months: 1 });
    const monthToMs = atLocal(timeZone, next, midnight);
    if (monthToMs > fromMs) {
      buckets.push({
        label: first.toPlainYearMonth().toString(),
        fromMs: monthFromMs,
        toMs: monthToMs,
      });
    }
    first = next;
  }
  return clipped(buckets, fromMs, toMs);
}

/** Keep adjacent spans separate. The earlier span owns any overlap. */
function disjointSpans(spans: Window[]): Window[] {
  spans.sort((a, b) => a.fromMs - b.fromMs || a.toMs - b.toMs);
  const result: Window[] = [];
  let end = -Infinity;
  for (const span of spans) {
    const fromMs = Math.max(end, span.fromMs);
    if (fromMs >= span.toMs) continue;
    result.push({ fromMs, toMs: span.toMs });
    end = span.toMs;
  }
  return result;
}

/** All shifts and overtime, for a calendar already scoped to its machines. */
export function shiftBuckets(calendar: WorkingCalendar, fromMs: number, toMs: number): Bucket[] {
  return shiftBucketsByEquipment(calendar, fromMs, toMs)();
}

/** Expand the regular shifts and resolve each deviation once per calendar. Machines
 * with the same overtime share their buckets. Omit the code for all deviations. */
export function shiftBucketsByEquipment(calendar: WorkingCalendar, fromMs: number, toMs: number) {
  const { timeZone } = calendar;
  const shifts: Window[] = [];
  const last = localDateOf(toMs, timeZone);
  for (
    let date = localDateOf(fromMs, timeZone).subtract({ days: 1 });
    Temporal.PlainDate.compare(date, last) <= 0;
    date = date.add({ days: 1 })
  ) {
    for (const shift of shiftsOn(calendar, date)) {
      const start = clockOf(shift.start);
      const end = clockOf(shift.end);
      const endDate = Temporal.PlainTime.compare(end, start) <= 0 ? date.add({ days: 1 }) : date;
      shifts.push({
        fromMs: resolveWallClock(timeZone, date, start),
        toMs: resolveWallClock(timeZone, endDate, end),
      });
    }
  }
  const plant: Window[] = [];
  const scoped = new Map<string, Window[]>();
  const overtime: Window[] = [];
  for (const deviation of calendar.deviations) {
    if (deviation.kind !== 'overtime') continue;
    const span = {
      fromMs: resolveLocalDateTime(timeZone, deviation.startsLocal),
      toMs: resolveLocalDateTime(timeZone, deviation.endsLocal),
    };
    if (!deviation.equipment?.length) plant.push(span);
    for (const code of deviation.equipment ?? []) {
      const spans = scoped.get(code) ?? [];
      spans.push(span);
      scoped.set(code, spans);
    }
    overtime.push(span);
  }
  const regular = disjointSpans(shifts).map((span) => shiftBucket(timeZone, span, ''));
  const cache = new Map<string, Bucket[]>();
  return (equipment?: string) => {
    const spans = equipment === undefined ? undefined : (scoped.get(equipment) ?? []);
    const key = spans?.map(({ fromMs, toMs }) => `${fromMs}:${toMs}`).join(',') ?? 'all';
    const cached = cache.get(key);
    if (cached) return cached;
    const relevant = spans ? [...plant, ...spans] : overtime;
    const buckets = withOvertime(regular, relevant, timeZone, fromMs, toMs);
    cache.set(key, buckets);
    return buckets;
  };
}

function shiftBucket(timeZone: string, span: Window, suffix: string): Bucket {
  const local = (ms: number) =>
    Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(timeZone);
  const from = local(span.fromMs);
  const to = local(span.toMs);
  return {
    ...span,
    label: `${from.toPlainDate().toString()} ${from.toPlainTime().toString({ smallestUnit: 'minute' })} to ${to.toPlainTime().toString({ smallestUnit: 'minute' })}${suffix}`,
  };
}
function withOvertime(
  shifts: Bucket[],
  overtime: Window[],
  timeZone: string,
  fromMs: number,
  toMs: number,
) {
  const buckets = [...shifts];
  for (const span of disjointSpans(overtime)) {
    if (span.toMs <= fromMs || span.fromMs >= toMs) continue;
    // Decide before clipping or removing shifts so scrolling cannot change the split points.
    const splitAtMidnight = span.toMs - span.fromMs > 86_400_000;
    for (const part of subtractWindows([span], shifts)) {
      if (part.toMs <= fromMs || part.fromMs >= toMs) continue;
      if (!splitAtMidnight) {
        buckets.push(shiftBucket(timeZone, part, ' overtime'));
        continue;
      }
      const days = productionDayBuckets({
        timeZone,
        productionDayStart: '00:00',
        fromMs: Math.max(part.fromMs, fromMs),
        toMs: Math.min(part.toMs, toMs),
      });
      for (const day of days) buckets.push(shiftBucket(timeZone, day, ' overtime'));
    }
  }
  buckets.sort((a, b) => a.fromMs - b.fromMs);
  return clipped(buckets, fromMs, toMs);
}

/**
 * Keep the production-day gap containing a wholly closed placement's setup.
 * The lane keeps complete edge shifts, the API clips them to its requested range.
 * Check the count before allocating the machine by bucket product.
 */
export function shiftWorkload(
  context: WorkloadPlan,
  calendar: WorkingCalendar,
  productionDayStart: string,
  range: Window,
  options: {
    wholeShifts?: boolean;
    /** Saved deviations identify machines by id, while the board uses codes. */
    equipmentIds?: ReadonlyMap<string, string>;
    checkCount?: (buckets: number, machines: number, jobs: number) => void;
  } = {},
): WorkloadBucket[] {
  const { timeZone } = calendar;
  const margin = options.wholeShifts ? 2 * 86_400_000 : 0;
  const fromMs = range.fromMs - margin;
  const toMs = range.toMs + margin;
  const shiftsFor = shiftBucketsByEquipment(calendar, fromMs, toMs);
  const groups = Map.groupBy(Object.entries(context.availability), ([code]) =>
    shiftsFor(options.equipmentIds?.get(code) ?? code),
  );
  const jobs = Map.groupBy(
    context.orders.flatMap((order) => order.jobOrders),
    (job) => job.equipment,
  );
  const result: WorkloadBucket[] = [];
  for (const [shifts, machines] of groups) {
    const availability = Object.fromEntries(machines);
    const jobOrders = machines.flatMap(([code]) => jobs.get(code) ?? []);
    const group = { ...context, availability, orders: [{ jobOrders }] };
    const gaps = closedGaps(group, shifts, timeZone, productionDayStart, fromMs, toMs);
    const buckets = [...shifts, ...gaps]
      .filter((bucket) => bucket.toMs > range.fromMs && bucket.fromMs < range.toMs)
      .sort((a, b) => a.fromMs - b.fromMs);
    options.checkCount?.(buckets.length, machines.length, jobOrders.length);
    const closed = new Set(gaps.map((gap) => gap.fromMs));
    for (const cell of workload(group, buckets)) {
      if (!closed.has(cell.fromMs) || cell.overloadS > 0) result.push(cell);
    }
  }
  return result;
}

function closedGaps(
  context: WorkloadPlan,
  shifts: readonly Bucket[],
  timeZone: string,
  productionDayStart: string,
  fromMs: number,
  toMs: number,
) {
  const starts: number[] = [];
  for (const order of context.orders) {
    for (const row of order.jobOrders) {
      if (!row.placement || !row.equipment) continue;
      const windows = context.availability[row.equipment];
      if (!windows) continue;
      const { setupStartMs, endMs } = row.placement;
      if (setupStartMs < fromMs || setupStartMs >= toMs) continue;
      if (workBetween(windows, setupStartMs, endMs) === 0) starts.push(setupStartMs);
    }
  }
  const dates = starts.length
    ? productionDayBuckets({ timeZone, productionDayStart, fromMs, toMs })
    : [];
  return dates.flatMap((date) =>
    subtractWindows([date], shifts)
      .filter(({ fromMs, toMs }) => starts.some((start) => start >= fromMs && start < toMs))
      .map(({ fromMs, toMs }) => ({
        fromMs,
        toMs,
        label: `${localDateOf(fromMs, timeZone).toString()} ${formatPlantTime(fromMs, timeZone)} to ${formatPlantTime(toMs, timeZone)} closed`,
      })),
  );
}

/**
 * The working segments of a placed row on its machine: its setup, then its run, as committed,
 * each capped at its planned seconds, so open time a calendar change added inside the span never
 * inflates the load. `closedS` is the planned work the span no longer holds, anchored where the
 * last laid segment ends, or at the setup start of a row with no open time at all.
 */
function partsOf(
  row: WorkloadJob,
  windows: Windows,
  { coverageFromMs = -Infinity, coverageToMs = Infinity, workloadHistory }: WorkloadPlan,
):
  | { setup: Windows; run: Windows; closedS: number; anchorMs: number; laid: boolean }
  | 'unavailable'
  | undefined {
  const span = row.placement;
  if (span === undefined || row.equipment === undefined) return undefined;
  const planned = row.plannedSetupS + row.plannedRunS;
  // Only a complete calendar can establish a shortfall against the full planned duration.
  const covered = span.setupStartMs >= coverageFromMs && span.endMs <= coverageToMs;
  const laidWorkingS = workBetween(windows, span.setupStartMs, span.endMs);
  const consumedS =
    laidWorkingS > 0 && span.setupStartMs < coverageFromMs && workloadHistory
      ? workloadHistory(row.equipment, span.setupStartMs, planned)
      : 0;
  if (consumedS === null) return 'unavailable';
  const setupS = Math.min(Math.max(0, row.plannedSetupS - consumedS), laidWorkingS);
  const setup = addWork(windows, span.setupStartMs, setupS);
  const run = addWork(
    windows,
    setup?.endMs ?? span.setupStartMs,
    Math.max(0, Math.min(planned - consumedS, laidWorkingS) - setupS),
  );
  const segments = [...(setup?.segments ?? []), ...(run?.segments ?? [])];
  const last = segments[segments.length - 1];
  return {
    setup: setup?.segments ?? [],
    run: run?.segments ?? [],
    closedS: covered ? Math.max(0, planned - laidWorkingS) : 0,
    anchorMs: last?.toMs ?? span.setupStartMs,
    laid: last !== undefined,
  };
}

/**
 * Whether a row's closed time belongs to a bucket: the end of its last laid segment lies in the
 * bucket, an end on the bucket's own end included; a row with no open time counts by its start.
 */
function closedTimeIn(parts: { anchorMs: number; laid: boolean }, bucket: Bucket): boolean {
  return parts.laid
    ? parts.anchorMs > bucket.fromMs && parts.anchorMs <= bucket.toMs
    : parts.anchorMs >= bucket.fromMs && parts.anchorMs < bucket.toMs;
}

/**
 * The workload of every machine of the context in every bucket (plan 18, Definition): available
 * working seconds, the seconds loaded by the job orders on the machine as the context places them
 * (a draft counts at its draft position), their setup and run split, the free time, the utilization
 * as a permille integer (null when closed) and the overload, with one item per job order that
 * loads the bucket. Machines by code, buckets in their order.
 */
export function workload(
  context: PlanContext | WorkloadPlan,
  buckets: readonly Bucket[],
): WorkloadBucket[] {
  const machines = Object.keys(context.availability).sort(compareCodeUnits);
  const result: WorkloadBucket[] = [];
  const rowsOn = new Map<string, WorkloadJob[]>();
  for (const order of context.orders) {
    for (const row of order.jobOrders) {
      if (row.equipment === undefined || row.placement === undefined) continue;
      const rows = rowsOn.get(row.equipment);
      if (rows) rows.push(row);
      else rowsOn.set(row.equipment, [row]);
    }
  }
  const partsByJob = new Map<WorkloadJob, ReturnType<typeof partsOf>>();
  for (const rows of rowsOn.values())
    rows.sort(
      (a, b) => compareCodeUnits(a.displayNumber, b.displayNumber) || compareCodeUnits(a.id, b.id),
    );
  for (const bucket of buckets) {
    for (const equipment of machines) {
      const windows = context.availability[equipment] ?? [];
      const availableS = workBetween(windows, bucket.fromMs, bucket.toMs);
      let setupS = 0;
      let runS = 0;
      let closedS = 0;
      let historyUnavailable = false;
      const items: WorkloadItem[] = [];
      for (const row of rowsOn.get(equipment) ?? []) {
        const parts = partsByJob.get(row) ?? partsOf(row, windows, context);
        if (parts === undefined) continue;
        partsByJob.set(row, parts);
        if (parts === 'unavailable') {
          const span = row.placement;
          if (
            span &&
            workBetween(
              windows,
              Math.max(bucket.fromMs, span.setupStartMs),
              Math.min(bucket.toMs, span.endMs),
            ) > 0
          )
            historyUnavailable = true;
          continue;
        }
        const rowSetup = workBetween(parts.setup, bucket.fromMs, bucket.toMs);
        const rowRun = workBetween(parts.run, bucket.fromMs, bucket.toMs);
        if (parts.closedS > 0 && closedTimeIn(parts, bucket)) closedS += parts.closedS;
        setupS += rowSetup;
        runS += rowRun;
        if (rowSetup + rowRun > 0)
          items.push({ jobOrder: row.displayNumber, seconds: rowSetup + rowRun });
      }
      const loadedS = setupS + runS;
      result.push({
        ...bucket,
        equipment,
        ...(historyUnavailable && { historyUnavailable }),
        availableS,
        loadedS,
        setupS,
        runS,
        freeS: Math.max(0, availableS - loadedS),
        utilizationPermille: availableS === 0 ? null : Math.round((loadedS * 1000) / availableS),
        overloadS: Math.max(0, loadedS - availableS) + closedS,
        items,
      });
    }
  }
  return result;
}
