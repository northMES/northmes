// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The analysis of a Gantt snapshot from the domain functions (plan 18, Where the computation runs):
// the snapshot's orders are the plan context of @northmes/planning-domain, so floatOf,
// criticalChain, releasesForOrder, constraintsOf and workload run over the loaded plan in the browser, the
// draft included, with the same code the server runs at Save (ADR 0057). The text the screens show
// for a constraint line and a binding constraint is rendered here, from the structured values.
import { formatDuration, formatPlantDateTime } from '@northmes/contracts/format';
import {
  addWork,
  constraintsOf,
  criticalChain,
  type ConstraintLine as DomainConstraintLine,
  floatOf,
  operationsInSequence,
  type PlanContext,
  type PlanEquipment,
  productionDayBuckets,
  type RowFloat,
  type Release as RowRelease,
  releasesForOrder,
  resolveLocalDateTime,
  runSecondsFor,
  subtractWindows,
  type Windows,
  workBetween,
  workload,
} from '@northmes/planning-domain';
import type {
  ConstraintLine,
  GanttAnalysis,
  GanttJobOrder,
  GanttOrder,
  GanttPlacement,
  GanttSnapshot,
  JobOrderAnalysis,
  OrderAnalysis,
} from './gantt-data.ts';
import { remainingQuantity } from './split-quantity.ts';
import { windowsForRange } from './timeline/availability-shading.ts';

/** A snapshot before its analysis. */
export type GanttSnapshotBase = Omit<GanttSnapshot, 'analysis'>;

/** Timeline geometry can round. Keep the saved decimal for labels, splits and run times. */
export function timelineQuantity(decimal: string) {
  return { quantity: Number(decimal), quantityText: decimal };
}

/** A half-open range in epoch milliseconds. */
export interface AnalysisRange {
  readonly fromMs: number;
  readonly toMs: number;
}

const day = 86_400_000;
const planningMargin = 53 * 7 * day;
const maxRange = 12 * 366 * day;

// At 0.15 px/hour three 4K viewports span nearly nine years. Bound both the
// calendar and daily buckets even when a draft extends the requested range.
function boundedRange(range: AnalysisRange): AnalysisRange {
  return { fromMs: range.fromMs, toMs: Math.min(range.toMs, range.fromMs + maxRange) };
}

/** Reuse a week's calendar during a drag. For an edit near a distant placement,
 * load its week without expanding the years between now and the placement. */
export function moveRangeOf(
  base: GanttSnapshotBase,
  startMs: number,
  jobOrderId?: string,
): AnalysisRange {
  const week = 7 * day;
  const weeks = Math.ceil((startMs - base.nowMs) / week);
  if (jobOrderId && startMs > base.nowMs + planningMargin) {
    const saved = orderOfRow(base.productionOrders, jobOrderId)?.jobOrders.find(
      (row) => row.id === jobOrderId,
    )?.placement;
    if (saved && Math.abs(startMs - saved.setupStartMs) <= planningMargin) {
      const toMs = base.nowMs + weeks * week;
      return { fromMs: toMs - week, toMs };
    }
  }
  return {
    fromMs: base.nowMs,
    toMs: Math.max(base.fenceMs, base.nowMs + Math.min(weeks * week, planningMargin)),
  };
}

/**
 * Extend the visible range to nearby placements, deadlines and the fence. A distant
 * date must not force expansion through all the intervening years. Keep the usual
 * day before and four weeks after for backward placement and forward cascades.
 */
function horizonOf(base: GanttSnapshotBase, range: AnalysisRange): AnalysisRange {
  let fromMs = Math.min(range.fromMs, base.nowMs);
  let toMs = Math.max(range.toMs, base.fenceMs);
  for (const order of base.productionOrders) {
    if (order.deadlineMs !== undefined) toMs = Math.max(toMs, order.deadlineMs);
    for (const row of order.jobOrders) {
      if (row.placement === undefined) continue;
      fromMs = Math.min(fromMs, row.placement.setupStartMs);
      toMs = Math.max(toMs, row.placement.endMs);
    }
  }
  return {
    fromMs: Math.max(fromMs, range.fromMs - planningMargin) - day,
    toMs: Math.min(toMs, range.toMs + planningMargin) + 28 * day,
  };
}

/**
 * The plan context of a snapshot: its orders as they are (the snapshot's shapes are the domain's),
 * availability per machine from the plant calendar over the horizon, now, the fence, the settings
 * and the machines. Machines inherit the plant calendar unless they have an override.
 */
export function planContextOf(base: GanttSnapshotBase, range: AnalysisRange): PlanContext {
  const context = contextForHorizon(base, horizonOf(base, boundedRange(range)));
  // A distant edit can depend on a lead that finished years earlier. Never
  // join the two calendars across the gap, where shifts are unknown.
  let history: { fromMs: number; windows: ReturnType<typeof windowsForRange> } | undefined;
  return {
    ...context,
    leadHistory(equipment, fromMs) {
      if (history?.fromMs !== fromMs) {
        history = {
          fromMs,
          windows: windowsForRange(base.calendar, base.plant.timeZone, {
            fromMs,
            toMs: fromMs + 28 * day,
          }),
        };
      }
      return history.windows(equipment);
    },
  };
}

/** Skip shutdowns without expanding their shifts. Machine overtime can reopen
 * a plant closure, so leave those intervals to the regular calendar reader. */
function workloadHistoryOf(base: GanttSnapshotBase, untilMs: number) {
  const { timeZone } = base.plant;
  const block = 28 * day;
  const history = new Map<number, ReturnType<typeof windowsForRange>>();
  const closures = new Map<string, Windows>();
  return (equipment: string, fromMs: number, plannedS: number) => {
    let closed = closures.get(equipment);
    if (!closed) {
      const shutdowns: AnalysisRange[] = [];
      const overtime: AnalysisRange[] = [];
      for (const deviation of base.calendar.deviations ?? []) {
        const scoped = deviation.equipment?.length;
        if (scoped && !deviation.equipment?.includes(equipment)) continue;
        if (!scoped && deviation.kind === 'overtime') continue;
        const spans = deviation.kind === 'nonWorking' ? shutdowns : overtime;
        spans.push({
          fromMs: resolveLocalDateTime(timeZone, deviation.startsLocal),
          toMs: resolveLocalDateTime(timeZone, deviation.endsLocal),
        });
      }
      closed = subtractWindows(shutdowns, overtime);
      closures.set(equipment, closed);
    }
    let consumedS = 0;
    let blocks = 0;
    let previous: number | undefined;
    for (const span of subtractWindows([{ fromMs, toMs: untilMs }], closed)) {
      for (let start = Math.floor(span.fromMs / block) * block; start < span.toMs; start += block) {
        if (start !== previous) blocks += 1;
        previous = start;
        if (blocks > Math.ceil(maxRange / block)) return null;
        let windows = history.get(start);
        if (!windows) {
          windows = windowsForRange(base.calendar, timeZone, {
            fromMs: start,
            toMs: start + block,
          });
          history.set(start, windows);
        }
        consumedS += workBetween(windows(equipment), span.fromMs, span.toMs);
        if (consumedS >= plannedS) return plannedS;
      }
    }
    return consumedS;
  };
}

function contextForHorizon(base: GanttSnapshotBase, horizon: AnalysisRange): PlanContext {
  const windowsOf = windowsForRange(base.calendar, base.plant.timeZone, horizon);
  const availability: Record<string, Windows> = {};
  const equipment: Record<string, PlanEquipment> = {};
  for (const machine of base.equipment) {
    availability[machine.code] = windowsOf(machine.code);
    equipment[machine.code] = { isPlannable: machine.isPlannable, calendar: machine.calendar };
  }
  return {
    nowMs: base.nowMs,
    fenceMs: base.fenceMs,
    settings: base.settings,
    coverageFromMs: horizon.fromMs,
    coverageToMs: horizon.toMs,
    workloadHistory: workloadHistoryOf(base, horizon.fromMs),
    availability,
    orders: base.productionOrders,
    equipment,
  };
}

/** A placement with its working segments laid over the machine's availability. */
export function placementWithSegments(
  row: Pick<GanttJobOrder, 'plannedSetupS' | 'plannedRunS'>,
  span: Pick<GanttPlacement, 'setupStartMs' | 'runStartMs' | 'endMs'>,
  windows: Windows,
): GanttPlacement {
  const laid = addWork(windows, span.setupStartMs, row.plannedSetupS + row.plannedRunS);
  const segments =
    laid === null || laid.segments.length === 0
      ? [{ fromMs: span.setupStartMs, toMs: span.endMs }]
      : laid.segments;
  return {
    setupStartMs: span.setupStartMs,
    runStartMs: span.runStartMs,
    endMs: span.endMs,
    segments,
  };
}

/** The context the text renderers need: the plant zone and the machine names. */
export interface TextContext {
  readonly timeZone: string;
  readonly machineName: (code: string | undefined) => string;
  readonly calendarName: string;
}

/**
 * A constraint line as the detail panel shows it (plan 18, The constraint list of a row): the
 * kind, its value in plant time and whether it holds, with the conflict code and the rows a broken
 * line involves.
 */
export function constraintText(line: DomainConstraintLine, text: TextContext): ConstraintLine {
  const at = (ms: number) => formatPlantDateTime(ms, text.timeZone);
  const base = {
    kind: line.kind,
    holds: line.holds,
    ...(line.code !== undefined && { code: line.code }),
    ...(line.involves !== undefined && { involves: line.involves }),
  };
  switch (line.kind) {
    case 'deadline': {
      const order = line.involves?.[0];
      const of = order === undefined ? 'Deadline' : `Deadline of order ${order}`;
      return {
        ...base,
        text: line.holds
          ? `${of}: ${at(line.atMs)}, slack ${formatDuration(line.slackElapsedS)}`
          : `${of}: ${at(line.atMs)}, late by ${formatDuration(-line.slackElapsedS)}`,
      };
    }
    case 'earliestStart':
      return {
        ...base,
        text: line.holds
          ? `Earliest start of the order: ${at(line.atMs)}`
          : `Earliest start of the order: ${at(line.atMs)}: starts before it`,
      };
    case 'release': {
      const lead = line.leadTimeS > 0 ? `, lead ${formatDuration(line.leadTimeS)}` : ', lead 0';
      const point =
        line.sendAheadQuantity > 0
          ? `${line.sendAheadQuantity} pieces complete at ${at(line.pointMs)}${lead}`
          : `${line.fromRow} ends ${at(line.pointMs)}${lead}`;
      const head = `Release from ${line.fromRow}: ${at(line.atMs)} (${point})`;
      return {
        ...base,
        ...(!line.holds && { clearsAtMs: line.atMs }),
        text:
          line.holds || line.beforeByS === undefined
            ? head
            : `${head}: starts ${formatDuration(line.beforeByS)} before its release`,
      };
    }
    case 'lastPiece':
      return {
        ...base,
        ...(!line.holds && { clearsAtMs: line.atMs }),
        text: `Last piece: ends at or after ${at(line.atMs)} (${line.fromRow} end plus lead plus one cycle)`,
      };
    case 'hardLock':
      return { ...base, text: 'Hard lock: the row keeps its machine and its start' };
    case 'started':
      return { ...base, text: 'Started: the machine and the actual start stay' };
    case 'frozenWindow':
      return {
        ...base,
        text: `Frozen window until ${at(line.atMs)}: the row keeps its machine and order`,
      };
    case 'held':
      return { ...base, text: "Held: another planner's draft holds the order" };
    case 'allowedMachines': {
      const names = line.equipment.map((code) => text.machineName(code)).join(', ');
      return {
        ...base,
        text: line.holds
          ? `Allowed machines: ${names}`
          : `Allowed machines: ${names}; the row's machine is not allowed`,
      };
    }
    case 'oneJobAtATime': {
      const machine = text.machineName(line.equipment);
      return {
        ...base,
        text:
          line.overlaps !== undefined
            ? `One job at a time on ${machine}: overlaps ${line.overlaps}`
            : line.next === undefined
              ? `One job at a time on ${machine}: nothing follows in the loaded range`
              : `One job at a time on ${machine}: next is ${line.next.row} at ${at(line.next.setupStartMs)}`,
      };
    }
    case 'calendar': {
      const name = line.calendar ?? text.calendarName;
      return {
        ...base,
        text: line.holds
          ? `Calendar ${name}: all work in open time`
          : `Calendar ${name}: ${formatDuration(line.closedS ?? 0)} of work in closed time`,
      };
    }
    case 'notPlannable':
      return {
        ...base,
        text: `${text.machineName(line.equipment)} is not plannable: autoplan leaves the row where it is`,
      };
  }
}

/**
 * The binding constraint of a row as one sentence of the Float section and the hover card (plan
 * 18, What the timeline shows): "Starts at its release: 1001.10 end plus 1 h lead".
 */
export function bindingSentence(
  float: RowFloat,
  release: RowRelease | undefined,
  leadTimeS: number,
  sendAheadQuantity: number,
  text: TextContext,
): string {
  const { binding } = float;
  switch (binding.kind) {
    case 'started':
      return 'Started: the actual start is its earliest start';
    case 'hardLock':
      return 'Hard-locked: the row stays where it is';
    case 'frozenWindow':
      return 'Starts at the fence of the frozen window';
    case 'earliestStart':
      return 'Starts at the earliest start of the order';
    case 'release': {
      const from = binding.boundBy ?? release?.fromRow ?? '?';
      const lead = leadTimeS > 0 ? ` plus ${formatDuration(leadTimeS)} lead` : ', lead 0';
      return sendAheadQuantity > 0
        ? `Starts at its release: ${sendAheadQuantity} pieces of ${from} complete${lead}`
        : `Starts at its release: ${from} end${lead}`;
    }
    case 'machine':
      return `Starts when ${binding.boundBy ?? '?'} ends on ${text.machineName(binding.equipment)}`;
    case 'calendar':
      return `Starts at the next working instant after its release from ${binding.boundBy ?? '?'}`;
    case 'free':
      return 'Nothing stops an earlier start';
  }
}

function orderForReview(
  order: GanttOrder,
  splits: ReadonlyMap<string, string>,
  context: PlanContext,
  invalidSetups: Set<string>,
): GanttOrder {
  if (!order.jobOrders.some((row) => splits.has(row.id))) return order;
  const jobOrders = order.jobOrders.map((row) => {
    const split = splits.get(row.id);
    if (!split || !row.placement || !row.equipment) return row;
    const remaining = remainingQuantity(row.quantityText ?? String(row.quantity), split);
    if (!remaining) return row;
    const plannedRunS = runSecondsFor(remaining, { ...row.rates, ...row.frozenCounts });
    const windows = context.availability[row.equipment] ?? [];
    const { setupStartMs, runStartMs } = row.placement;
    const work = addWork(windows, setupStartMs, row.plannedSetupS + plannedRunS);
    // Save keeps both starts. A closure during setup can shift only the run.
    if (
      !work ||
      work.startMs !== setupStartMs ||
      addWork(windows, setupStartMs, row.plannedSetupS)?.endMs !== runStartMs
    ) {
      invalidSetups.add(row.id);
      return row;
    }
    return {
      ...row,
      ...timelineQuantity(remaining),
      plannedRunS,
      placement: { ...row.placement, endMs: work.endMs, segments: work.segments },
    };
  });
  return { ...order, jobOrders };
}

// Save cannot release a successor while the new sibling has no placement.
// Keep that dependency out of the visible rows until the split is saved.
function splitPredecessors(order: GanttOrder, splits: ReadonlyMap<string, string>) {
  const operations = operationsInSequence(order);
  const blocked = new Map<string, GanttJobOrder>();
  for (const row of order.jobOrders) {
    if (!splits.has(row.id)) continue;
    const index = operations.findIndex((op) => op.id === row.operationId);
    if (index < 0) continue;
    const next = operations[index + 1];
    if (!next) continue;
    const current = blocked.get(next.id);
    // An evicted placement still blocks the successor, unlike an unplaced sibling.
    if (!current || (!current.placement && (row.placement || !current.awaitingPlacement)))
      blocked.set(next.id, row);
  }
  return blocked;
}

/**
 * The analysis of a snapshot over a visible range: the float, release and constraint list of
 * every job order, the slack, late-by and chain of every order, and the workload of the production
 * days whose start lies in the range, all from the domain functions.
 */
export function analyzeGantt(
  base: GanttSnapshotBase,
  requested: AnalysisRange,
  moved?: ReadonlySet<string>,
  splitQuantities?: ReadonlyMap<string, string>,
): GanttAnalysis {
  const range = boundedRange(requested);
  const horizon = horizonOf(base, range);
  const context = contextForHorizon(base, horizon);
  // Only conflict review uses the shorter reservations. Bars, summaries and workload
  // keep the saved split sources until Save creates the unplaced siblings.
  const invalidSetups = new Set<string>();
  const reviewOrders = splitQuantities
    ? base.productionOrders.map((order) =>
        orderForReview(order, splitQuantities, context, invalidSetups),
      )
    : base.productionOrders;
  const review = splitQuantities ? { ...context, orders: reviewOrders } : context;
  const outside = ({ placement }: GanttJobOrder) =>
    placement !== undefined &&
    (placement.setupStartMs < horizon.fromMs || placement.endMs > horizon.toMs);
  // Backward scheduling from a deadline beyond the calendar would silently use
  // its last shift. Omit that float throughout the chain, keeping elapsed slack.
  const floatOrders = base.productionOrders.map((order) => {
    const { deadlineMs, ...undated } = order;
    if (
      deadlineMs === undefined ||
      deadlineMs < horizon.fromMs ||
      deadlineMs > horizon.toMs ||
      order.jobOrders.some(outside)
    )
      return undated;
    return order;
  });
  const floatContext = { ...context, orders: floatOrders };
  const text: TextContext = {
    timeZone: base.plant.timeZone,
    machineName: (code) =>
      base.equipment.find((machine) => machine.code === code)?.name ?? code ?? 'no machine',
    calendarName: base.calendar.name,
  };
  const orders: Record<string, OrderAnalysis> = {};
  const jobOrders: Record<string, JobOrderAnalysis> = {};
  for (const [index, order] of base.productionOrders.entries()) {
    // A run before the horizon would otherwise start at the first loaded shift.
    // Keep the original placements for elapsed time and overlap checks.
    const releaseOrder = order.jobOrders.some(outside)
      ? {
          ...order,
          jobOrders: order.jobOrders.map((row) => {
            if (!outside(row)) return row;
            const { placement: _, ...unplaced } = row;
            return unplaced;
          }),
        }
      : order;
    const releaseFor = releasesForOrder(releaseOrder, context);
    const floatOrder = floatOrders[index] ?? order;
    const float = floatOf(floatOrder, floatContext, releaseFor);
    const chain = criticalChain(floatOrder, floatContext);
    // A span covers all saved placements, including unloaded chunks. A draft can move its
    // endpoint, and an unplaced job can extend it, so neither has a known end from that span.
    const saved =
      float.plannedEndMs === undefined &&
      order.jobOrders.length > 0 &&
      order.jobOrders.every(
        (job) => !moved?.has(job.id) && (job.placement || job.awaitingPlacement),
      )
        ? order.span
        : undefined;
    const plannedStartMs = saved?.fromMs ?? float.plannedStartMs;
    const plannedEndMs = saved?.toMs ?? float.plannedEndMs;
    const slackElapsedS =
      plannedEndMs !== undefined && order.deadlineMs !== undefined
        ? (order.deadlineMs - plannedEndMs) / 1000
        : float.slackElapsedS;
    orders[order.id] = {
      ...(slackElapsedS === undefined
        ? { late: false as const, slackElapsedS: undefined }
        : { late: slackElapsedS < 0, slackElapsedS }),
      ...(float.lateByWorking !== undefined && { lateByWorking: float.lateByWorking }),
      ...(plannedStartMs !== undefined && { plannedStartMs }),
      ...(plannedEndMs !== undefined && { plannedEndMs }),
      ...(chain.rows.length > 0 && {
        chain: { rows: chain.rows, criticalRows: chain.criticalRows, continues: chain.continues },
      }),
    };
    const reviewOrder = reviewOrders[index] ?? order;
    const blocked = splitQuantities ? splitPredecessors(reviewOrder, splitQuantities) : undefined;
    const reviewRelease: typeof releaseFor = (row) =>
      blocked?.has(row.operationId) ? undefined : releaseFor(row);
    for (const row of reviewOrder.jobOrders) {
      const rowFloat = float.rows[row.id];
      const release = reviewRelease(row);
      const constraints = constraintsOf(reviewOrder, row, review, plannedEndMs, reviewRelease)
        .filter((line) => line.kind !== 'calendar' || !outside(row))
        .map((line): ConstraintLine => {
          if (line.kind === 'calendar' && invalidSetups.has(row.id))
            return {
              kind: 'calendar',
              holds: false,
              code: 'CLOSED_TIME',
              splitSourceId: row.id,
              text: `The calendar no longer supports the saved setup for ${row.displayNumber}. Reschedule before splitting.`,
            };
          return constraintText(line, text);
        });
      const source = blocked?.get(row.operationId);
      if (
        source &&
        row.placement &&
        (source.placement || source.awaitingPlacement || moved?.has(row.id))
      ) {
        constraints.push({
          kind: 'release',
          holds: false,
          code: 'PRECEDENCE',
          splitSourceId: source.id,
          involves: [source.displayNumber],
          text: `${row.displayNumber} is scheduled while the new job split from ${source.displayNumber} is unplaced.`,
        });
      }
      jobOrders[row.id] = {
        ...(rowFloat !== undefined && { float: rowFloat }),
        ...(release !== undefined && { release }),
        constraints,
      };
    }
  }
  // The production days whose start lies in the range: the day that began before the range, of
  // which the range holds the last hours, is not a bucket of this range.
  const { timeZone, productionDayStart } = base.plant;
  const buckets = productionDayBuckets({
    timeZone,
    productionDayStart,
    fromMs: range.fromMs,
    toMs: range.toMs,
  }).filter(
    (bucket) =>
      resolveLocalDateTime(timeZone, `${bucket.label}T${productionDayStart}`) >= range.fromMs,
  );
  return { jobOrders, orders, workload: workload(context, buckets) };
}

/** The order of a job order in a snapshot. */
export function orderOfRow(
  orders: readonly GanttOrder[],
  jobOrderId: string,
): GanttOrder | undefined {
  return orders.find((order) => order.jobOrders.some((row) => row.id === jobOrderId));
}
