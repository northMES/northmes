// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The rules between consecutive operations P and N of one order (plan 07, Rules between
// operations): the release of N from P's rows at their positions, with the send-ahead quantity and
// the lead time, and the last-piece bound on each N row's end.
import {
  addWork,
  nextWorkingInstant,
  type Placement,
  subtractWork,
  type Windows,
  workBetween,
} from './calendar/windows.ts';
import { oneCycleSeconds, runSecondsFor } from './duration.ts';
import {
  availabilityOn,
  operationsInSequence,
  type PlanContext,
  type PlanJobOrder,
  type PlanOperation,
  type PlanOrder,
  rowsOfOperation,
} from './plan-context.ts';

/** The release of an operation from its predecessor, which the link draws (plan 18). */
export interface Release {
  /** The predecessor row that sets the release: the latest-ending one, or the one that completes the send-ahead quantity. */
  readonly fromRow: string;
  readonly fromJobOrderId: string;
  /** The release point: the predecessor's latest end, or the instant its send-ahead quantity is complete. */
  readonly pointMs: number;
  /** The release instant: the release point plus the lead time. */
  readonly atMs: number;
}

/** The predecessor of an operation in the order's sequence, with the operation itself. */
export function predecessorOf(
  order: PlanOrder,
  operationId: string,
): { readonly operation: PlanOperation; readonly predecessor: PlanOperation } | undefined {
  const operations = operationsInSequence(order);
  const index = operations.findIndex((each) => each.id === operationId);
  const operation = operations[index];
  const predecessor = operations[index - 1];
  if (operation === undefined || predecessor === undefined) return undefined;
  return { operation, predecessor };
}

/**
 * A lead time laid forward from an instant: elapsed clock time by default, or working time on the
 * later operation's machine when the plant counts lead times that way.
 */
export function leadForward(
  leadS: number,
  fromMs: number,
  later: Windows,
  context: PlanContext,
): number | null {
  if (context.settings.leadTimeBasis === 'working') {
    return addWork(later, fromMs, leadS)?.endMs ?? null;
  }
  return fromMs + leadS * 1000;
}

/** A lead time laid backward from an instant, the mirror of leadForward. */
export function leadBackward(
  leadS: number,
  untilMs: number,
  later: Windows,
  context: PlanContext,
): number | null {
  if (context.settings.leadTimeBasis === 'working') {
    return subtractWork(later, untilMs, leadS)?.startMs ?? null;
  }
  return untilMs - leadS * 1000;
}

interface Run {
  readonly row: PlanJobOrder;
  readonly pieces: number;
  readonly laid: Placement;
}

/** Invert the same rounded run duration used for placement, including whole-cycle batches. */
function completedBy({ row, pieces, laid }: Run, atMs: number): number {
  if (atMs < laid.startMs) return 0;
  if (atMs >= laid.endMs) return pieces;
  const seconds = workBetween(laid.segments, laid.startMs, atMs);
  let low = 0;
  let high = pieces;
  while (low < high) {
    const mid = low + Math.ceil((high - low) / 2);
    if (runSecondsFor(mid, row.rates) <= seconds) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * The release point of an operation from its predecessor's rows at their positions: the latest end
 * over the rows, or, with a send-ahead quantity, the first instant at which the rows together have
 * produced it, with the row that completes it. Undefined while a predecessor row is unplaced,
 * null when the calendar cannot establish its completion.
 */
function releasePoint(
  rows: readonly PlanJobOrder[],
  sendAheadQuantity: number,
  context: PlanContext,
): { readonly row: PlanJobOrder; readonly pointMs: number } | null | undefined {
  if (rows.length === 0 || rows.some((row) => row.placement === undefined)) return undefined;
  if (sendAheadQuantity <= 0) {
    let latest: { row: PlanJobOrder; pointMs: number } | undefined;
    for (const row of rows) {
      const endMs = row.placement?.endMs ?? 0;
      if (latest === undefined || endMs > latest.pointMs) latest = { row, pointMs: endMs };
    }
    return latest;
  }
  if (!Number.isSafeInteger(sendAheadQuantity)) return undefined;
  // Lay each contributing run once. As before, every such run must fit in the horizon.
  const runs: Run[] = [];
  let low = Infinity;
  let high = -Infinity;
  let total = 0;
  for (const row of rows) {
    const pieces = Math.min(Math.floor(row.quantity), sendAheadQuantity);
    if (pieces <= 0 || !row.placement) continue;
    if (row.placement.runStartMs < (context.coverageFromMs ?? -Infinity)) return null;
    const windows = availabilityOn(context, row.equipment);
    const laid = addWork(windows, row.placement.runStartMs, runSecondsFor(pieces, row.rates));
    if (!laid) return null;
    runs.push({ row, pieces, laid });
    low = Math.min(low, laid.startMs);
    high = Math.max(high, laid.endMs);
    total += pieces;
  }
  if (total < sendAheadQuantity) return undefined;
  const only = runs[0];
  if (runs.length === 1 && only) return { row: only.row, pointMs: only.laid.endMs };

  // Find the first millisecond with enough pieces across all rows.
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    const completed = runs.reduce((sum, run) => sum + completedBy(run, mid), 0);
    if (completed >= sendAheadQuantity) high = mid;
    else low = mid + 1;
  }
  // Resolve simultaneous completions in rowsOfOperation order, as in a stable merge.
  const before = runs.map((run) => completedBy(run, low - 1));
  let remaining = sendAheadQuantity - before.reduce((sum, count) => sum + count, 0);
  for (const [index, run] of runs.entries()) {
    remaining -= completedBy(run, low) - (before[index] ?? 0);
    if (remaining <= 0) return { row: run.row, pointMs: low };
  }
  return undefined;
}

/**
 * The release of an operation from its predecessor at the predecessor rows' planned positions:
 * none for the first operation, or while a predecessor row is unplaced or the horizon runs out.
 */
export function releaseOf(
  order: PlanOrder,
  operationId: string,
  context: PlanContext,
  equipment?: string,
): Release | undefined {
  const release = releaseForPlacement(order, operationId, context, equipment);
  return release == null || release.atMs === null ? undefined : release;
}

/** Share send-ahead work only while analysing one order at its current placements. */
export function releasesForOrder(order: PlanOrder, context: PlanContext) {
  const operations = new Map<string, Map<string | undefined, Release | undefined>>();
  return (row: PlanJobOrder): Release | undefined => {
    const { operationId, equipment } = row;
    let releases = operations.get(operationId);
    if (!releases) {
      releases = new Map();
      operations.set(operationId, releases);
    }
    if (!releases.has(equipment)) {
      releases.set(equipment, releaseOf(order, operationId, context, equipment));
    }
    return releases.get(equipment);
  };
}

function leadWindows(context: PlanContext, equipment: string | undefined, fromMs: number): Windows {
  if (
    context.settings.leadTimeBasis === 'working' &&
    fromMs < (context.coverageFromMs ?? -Infinity)
  ) {
    return equipment ? (context.leadHistory?.(equipment, fromMs) ?? []) : [];
  }
  return availabilityOn(context, equipment);
}

/** A gap in coverage (null) cannot support a move, even with Cascade off.
 * A lead known to extend past the loaded horizon still supports a manual conflict. */
export function releaseForPlacement(
  order: PlanOrder,
  operationId: string,
  context: PlanContext,
  equipment?: string,
): Release | { readonly fromRow: string; readonly atMs: null } | null | undefined {
  const pair = predecessorOf(order, operationId);
  if (pair === undefined) return undefined;
  const { operation, predecessor } = pair;
  const point = releasePoint(
    rowsOfOperation(order, predecessor),
    predecessor.sendAheadQuantity,
    context,
  );
  if (point == null) return point;
  const later = equipment ?? rowsOfOperation(order, operation)[0]?.equipment;
  const atMs = leadForward(
    operation.leadTimeS,
    point.pointMs,
    leadWindows(context, later, point.pointMs),
    context,
  );
  if (atMs === null) {
    if (point.pointMs < (context.coverageFromMs ?? -Infinity)) return null;
    return { fromRow: point.row.displayNumber, atMs: null };
  }
  return {
    fromRow: point.row.displayNumber,
    fromJobOrderId: point.row.id,
    pointMs: point.pointMs,
    atMs,
  };
}

/**
 * The instant a row's run may start under the release: the release instant, moved forward to the
 * next working instant on the row's machine.
 */
export function runStartBound(release: Release, windows: Windows): number | null {
  return nextWorkingInstant(windows, release.atMs);
}

/**
 * The last-piece bound of a row of operation N (plan 07 rule 4): its end lies no earlier than the
 * predecessor's latest end plus the lead time plus one N cycle on the row's machine. Undefined
 * while a predecessor row is unplaced or the calendar cannot establish the bound.
 */
export function lastPieceMinEnd(
  order: PlanOrder,
  row: PlanJobOrder,
  context: PlanContext,
): number | undefined {
  return lastPieceForPlacement(order, row, context) ?? undefined;
}

/** Undefined means no bound applies yet. Null means a placed predecessor
 * requires a bound that the available shifts cannot establish. */
export function lastPieceForPlacement(
  order: PlanOrder,
  row: PlanJobOrder,
  context: PlanContext,
): number | null | undefined {
  const pair = predecessorOf(order, row.operationId);
  if (pair === undefined) return undefined;
  const predecessorRows = rowsOfOperation(order, pair.predecessor);
  if (
    predecessorRows.length === 0 ||
    predecessorRows.some((each) => each.placement === undefined)
  ) {
    return undefined;
  }
  const latestEndMs = Math.max(...predecessorRows.map((each) => each.placement?.endMs ?? 0));
  const windows = leadWindows(context, row.equipment, latestEndMs);
  const afterLead = leadForward(pair.operation.leadTimeS, latestEndMs, windows, context);
  if (afterLead === null) return null;
  return addWork(windows, afterLead, oneCycleSeconds(row.rates))?.endMs ?? null;
}
