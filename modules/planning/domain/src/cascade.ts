// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// Cascade (plan 18, Auto-scheduling in a draft): after a move of one job order, the later
// operations of the same order move later when the move broke a rule between operations, never
// earlier, never past a fixed row. Rows of other orders never move; a collision with one is an
// OVERLAP. The result is what the draft writes and what the drag preview draws.
import { addWork, nextWorkingInstant, subtractWork, type Windows } from './calendar/windows.ts';
import {
  availabilityOn,
  compareRows,
  type JobOrderSpan,
  operationsInSequence,
  type PlanContext,
  type PlanJobOrder,
  type PlanOperation,
  type PlanOrder,
  type Reservation,
  reservationsOn,
  rowsOfOperation,
} from './plan-context.ts';
import {
  lastPieceForPlacement,
  predecessorOf,
  type Release,
  releaseForPlacement,
} from './release.ts';

/** A move of one job order to a setup start, on its machine or on another allowed one. */
export interface Move {
  readonly jobOrderId: string;
  readonly setupStartMs: number;
  readonly equipment?: string;
}

export interface CascadeOptions {
  /** The Cascade switch of Board options; on by default (plan 18, working default). */
  readonly cascade?: boolean;
  /** Setup remaining on the moved row after a run saves its retool (ADR 0083). */
  readonly runSetupS?: number;
}

export type MoveReason = 'moved' | 'snappedToRelease' | 'snappedToLastPiece' | 'cascade' | 'run';

/** One draft change the cascade writes: a row from its old span to its new one. */
export interface PlacedMove {
  readonly jobOrderId: string;
  readonly displayNumber: string;
  readonly equipment: string;
  readonly from?: JobOrderSpan;
  readonly to: JobOrderSpan;
  readonly reason: MoveReason;
  /**
   * For a drop before the row's release: the release it snapped forward to, with `atMs` the
   * release instant. For a drop that broke the row's last-piece bound: the setup start it snapped
   * forward to as `atMs` and the end bound as `minEndMs`.
   */
  readonly snappedTo?: {
    readonly fromRow: string;
    readonly atMs: number;
    readonly minEndMs?: number;
  };
  /** The planned setup the move sets on the row: zero for a setup a run saves, the full setup when a split gives it back (ADR 0083). */
  readonly setupS?: number;
  readonly runS?: number;
}

export type ConflictKind = 'LEAD_TIME' | 'SEND_AHEAD' | 'LAST_PIECE' | 'OVERLAP' | 'FROZEN_WINDOW';

/** A broken rule that remains after the cascade, with the instant that clears it where one exists. */
export interface Conflict {
  readonly kind: ConflictKind;
  /** The rows it involves, by display number: the earlier row first. */
  readonly rows: readonly string[];
  readonly clearsAtMs?: number;
}

/** Why the cascade stopped at a successor row it could not move. */
export interface CascadeStop {
  readonly row: string;
  readonly jobOrderId: string;
  readonly reason: 'hardLock' | 'started' | 'held' | 'frozenWindow' | 'horizon';
}

/**
 * The refusal of the move itself: `PINNED`, `STARTED` and `LOCKED` from judgeMove (plan 07), and
 * `NOT_ALLOWED` for a machine the operation's routing forbids, refused before a draft change is
 * written (plan 18, The constraint kinds). None is confirmable.
 */
export type MoveRefusal = 'PINNED' | 'STARTED' | 'LOCKED' | 'NOT_ALLOWED' | 'TOOL_UNAVAILABLE';

function missingTool(row: PlanJobOrder) {
  return row.toolId != null && !row.tools?.some((choice) => choice.toolId === row.toolId);
}

export interface CascadeResult {
  /** The draft changes, the moved row first, then the successors in the order they moved. */
  readonly moves: readonly PlacedMove[];
  readonly stop?: CascadeStop;
  readonly conflicts: readonly Conflict[];
  readonly refused?: MoveRefusal;
  /** The order with the moves applied. */
  readonly order: PlanOrder;
}

function horizonStop(order: PlanOrder, row: PlanJobOrder): CascadeResult {
  return {
    moves: [],
    conflicts: [],
    stop: { row: row.displayNumber, jobOrderId: row.id, reason: 'horizon' },
    order,
  };
}

/** The context with one order replaced by its working copy. */
function withOrder(context: PlanContext, order: PlanOrder): PlanContext {
  return {
    ...context,
    orders: context.orders.map((each) => (each.id === order.id ? order : each)),
  };
}

function withPlacement(
  order: PlanOrder,
  placed: PlanJobOrder,
  equipment: string,
  span: JobOrderSpan,
): PlanOrder {
  return {
    ...order,
    jobOrders: order.jobOrders.map((row) =>
      row.id === placed.id ? { ...placed, equipment, placement: span } : row,
    ),
  };
}

/** Why a row is fixed for the cascade (plan 18, Cascade rule 5), or undefined when it may move. */
function fixedReason(
  operation: PlanOperation,
  row: PlanJobOrder,
  context: PlanContext,
): CascadeStop['reason'] | undefined {
  if (operation.isLocked) return 'hardLock';
  if (row.status !== 'planned') return 'started';
  if (row.held === true) return 'held';
  const s = row.placement?.setupStartMs;
  if (s !== undefined && s >= context.nowMs && s < context.fenceMs) return 'frozenWindow';
  return undefined;
}

/** A row laid from a setup start: its retool, then its run, over the machine's availability. */
function layFrom(row: PlanJobOrder, setupStartMs: number, windows: Windows): JobOrderSpan | null {
  const whole = addWork(windows, setupStartMs, row.plannedSetupS + row.plannedRunS);
  const setup = addWork(windows, setupStartMs, row.plannedSetupS);
  if (whole === null || setup === null) return null;
  return { setupStartMs: whole.startMs, runStartMs: setup.endMs, endMs: whole.endMs };
}

/** The setup start a row needs for its run to start at an instant: the retool laid backward. */
function setupStartForRun(row: PlanJobOrder, runStartMs: number, windows: Windows): number {
  // Without retool the setup starts with the run: zero work laid backward from the start of a
  // window would land at the end of the window before it.
  if (row.plannedSetupS <= 0) return runStartMs;
  return subtractWork(windows, runStartMs, row.plannedSetupS)?.startMs ?? runStartMs;
}

/** The earliest setup start under a release: the run start (or the setup start) at or after it. */
function startUnderRelease(
  row: PlanJobOrder,
  release: Release,
  windows: Windows,
  context: PlanContext,
): number {
  const runBound = nextWorkingInstant(windows, release.atMs) ?? release.atMs;
  return context.settings.retoolOverlapsLeadTime
    ? setupStartForRun(row, runBound, windows)
    : runBound;
}

/** Whether a row at a span satisfies its release. */
function satisfiesRelease(span: JobOrderSpan, release: Release, context: PlanContext): boolean {
  const start = context.settings.retoolOverlapsLeadTime ? span.runStartMs : span.setupStartMs;
  return start >= release.atMs;
}

/** The reservation a span overlaps on a machine, other than the row's own, the earliest first. */
function overlapOf(
  span: JobOrderSpan,
  rowId: string,
  reservations: readonly Reservation[],
): Reservation | undefined {
  return reservations.find(
    (reservation) =>
      reservation.row.id !== rowId &&
      reservation.span.setupStartMs < span.endMs &&
      reservation.span.endMs > span.setupStartMs,
  );
}

const placementAttempts = 200;

/**
 * The span of a successor row under its release and its last-piece bound: from the earliest start
 * under the release, moved right past every reservation it overlaps on its machine, and right again
 * until the last-piece bound holds (plan 18, Cascade rule 4). Null past the horizon. A run places
 * the rows it saves no setup on the same way (ADR 0083).
 */
export function placeUnderRelease(
  order: PlanOrder,
  row: PlanJobOrder,
  release: Release,
  context: PlanContext,
): JobOrderSpan | null {
  const minEndMs = lastPieceForPlacement(order, row, context);
  return minEndMs === null ? null : placeWithBound(row, release, minEndMs, context);
}

function placeWithBound(
  row: PlanJobOrder,
  release: Release,
  minEndMs: number | undefined,
  context: PlanContext,
): JobOrderSpan | null {
  if (row.equipment === undefined) return null;
  const windows = availabilityOn(context, row.equipment);
  const reservations = reservationsOn(context, row.equipment);
  let setupStartMs = startUnderRelease(row, release, windows, context);
  for (let attempt = 0; attempt < placementAttempts; attempt += 1) {
    const span = layFrom(row, setupStartMs, windows);
    if (span === null) return null;
    const overlap = overlapOf(span, row.id, reservations);
    if (overlap !== undefined) {
      setupStartMs = nextWorkingInstant(windows, overlap.span.endMs) ?? overlap.span.endMs;
      continue;
    }
    if (minEndMs !== undefined && span.endMs < minEndMs) {
      const shifted = subtractWork(windows, minEndMs, row.plannedSetupS + row.plannedRunS);
      if (shifted === null) return null;
      setupStartMs = Math.max(shifted.startMs, span.setupStartMs + 1);
      continue;
    }
    return span;
  }
  return null;
}

/** The conflict of a row that lies before its release or its last-piece bound, if any. */
function ruleConflict(
  order: PlanOrder,
  row: PlanJobOrder,
  release: NonNullable<ReturnType<typeof releaseForPlacement>>,
  minEndMs: number | undefined,
  context: PlanContext,
): Conflict | undefined {
  const span = row.placement;
  if (span === undefined) return undefined;
  const pair = predecessorOf(order, row.operationId);
  if (release.atMs === null || !satisfiesRelease(span, release, context)) {
    const sendAhead = (pair?.predecessor.sendAheadQuantity ?? 0) > 0;
    return {
      kind: sendAhead ? 'SEND_AHEAD' : 'LEAD_TIME',
      rows: [release.fromRow, row.displayNumber],
      ...(release.atMs !== null && { clearsAtMs: release.atMs }),
    };
  }
  if (minEndMs !== undefined && span.endMs < minEndMs) {
    return { kind: 'LAST_PIECE', rows: [release.fromRow, row.displayNumber], clearsAtMs: minEndMs };
  }
  return undefined;
}

/**
 * A move of one job order and the cascade it causes (plan 18, Cascade): the moved row is laid at
 * its dropped setup start, snapped forward to the next working instant on the machine and, with
 * cascade on, to its own release and last-piece bound. Then each row of the later operations, in
 * sequence order and the tie order, stays when its release and its last-piece bound hold, moves to
 * the earliest position that satisfies them on its own machine when they do not, and stops the
 * cascade when it is fixed. With cascade off the move stands alone and every broken rule is
 * reported. Pure, deterministic and permutation-invariant.
 */
export function cascade(
  order: PlanOrder,
  move: Move,
  context: PlanContext,
  options: CascadeOptions = {},
): CascadeResult {
  const cascadeOn = options.cascade ?? true;
  const operations = operationsInSequence(order);
  const original = order.jobOrders.find((row) => row.id === move.jobOrderId);
  const destination = move.equipment ?? original?.equipment;
  const times = destination ? original?.machineTimes?.get(destination) : undefined;
  const moved = original && {
    ...original,
    ...times,
    ...(options.runSetupS !== undefined && { plannedSetupS: options.runSetupS }),
  };
  const movedOperation = operations.find((each) => each.id === moved?.operationId);
  if (moved === undefined || movedOperation === undefined) {
    return { moves: [], conflicts: [], order };
  }
  const refusal = fixedReason(movedOperation, moved, context);
  if (refusal === 'hardLock') return { moves: [], conflicts: [], refused: 'PINNED', order };
  if (refusal === 'started') return { moves: [], conflicts: [], refused: 'STARTED', order };
  if (refusal === 'held') return { moves: [], conflicts: [], refused: 'LOCKED', order };
  if (missingTool(moved)) return { moves: [], conflicts: [], refused: 'TOOL_UNAVAILABLE', order };

  const equipment = move.equipment ?? moved.equipment;
  if (equipment === undefined) return { moves: [], conflicts: [], order };
  if (move.equipment !== undefined && !movedOperation.allowedEquipment.includes(move.equipment)) {
    return { moves: [], conflicts: [], refused: 'NOT_ALLOWED', order };
  }
  const windows = availabilityOn(context, equipment);
  const moves: PlacedMove[] = [];
  const conflicts: Conflict[] = [];
  let working = order;

  // The moved row: the forward snap, then with cascade on its own release and last-piece bound.
  let setupStartMs = nextWorkingInstant(windows, move.setupStartMs) ?? move.setupStartMs;
  let reason: MoveReason = 'moved';
  let snappedTo: PlacedMove['snappedTo'];
  const ownRelease = releaseForPlacement(order, movedOperation.id, context, equipment);
  const ownMinEndMs =
    ownRelease?.atMs == null
      ? undefined
      : lastPieceForPlacement(order, { ...moved, equipment }, context);
  if (ownRelease === null || ownMinEndMs === null || (cascadeOn && ownRelease?.atMs === null)) {
    return horizonStop(order, moved);
  }
  if (cascadeOn && ownRelease !== undefined && ownRelease.atMs !== null) {
    // A drop before the release is a snap to it, also when the working-time snap of the calendar
    // lands on the release by itself: the reason tells the planner why the row did not go earlier.
    const underRelease = startUnderRelease(moved, ownRelease, windows, context);
    if (setupStartMs < underRelease || move.setupStartMs < underRelease) {
      setupStartMs = underRelease;
      reason = 'snappedToRelease';
      snappedTo = { fromRow: ownRelease.fromRow, atMs: ownRelease.atMs };
    }
    const minEndMs = ownMinEndMs;
    const laid = layFrom(moved, setupStartMs, windows);
    if (minEndMs !== undefined && laid !== null && laid.endMs < minEndMs) {
      const shifted = subtractWork(windows, minEndMs, moved.plannedSetupS + moved.plannedRunS);
      if (
        shifted !== null &&
        (shifted.startMs > setupStartMs || shifted.startMs > move.setupStartMs)
      ) {
        setupStartMs = shifted.startMs;
        reason = 'snappedToLastPiece';
        snappedTo = { fromRow: ownRelease.fromRow, atMs: shifted.startMs, minEndMs };
      }
    }
  }
  const span = layFrom(moved, setupStartMs, windows);
  if (span === null) return horizonStop(order, moved);
  moves.push({
    jobOrderId: moved.id,
    displayNumber: moved.displayNumber,
    equipment,
    ...(moved.placement !== undefined && { from: moved.placement }),
    to: span,
    ...(times && { setupS: moved.plannedSetupS, runS: moved.plannedRunS }),
    reason,
    ...(snappedTo !== undefined && { snappedTo }),
  });
  working = withPlacement(working, moved, equipment, span);
  let ctx = withOrder(context, working);

  if (span.setupStartMs >= context.nowMs && span.setupStartMs < context.fenceMs) {
    conflicts.push({ kind: 'FROZEN_WINDOW', rows: [moved.displayNumber] });
  }

  // The later operations, each row under its release from the rows as they now lie.
  let stop: CascadeStop | undefined;
  const start = operations.findIndex((each) => each.id === movedOperation.id);
  successors: for (const operation of operations.slice(start + 1)) {
    if (stop !== undefined) break;
    const rows = rowsOfOperation(working, operation).sort(
      (a, b) =>
        (a.placement?.setupStartMs ?? Number.POSITIVE_INFINITY) -
          (b.placement?.setupStartMs ?? Number.POSITIVE_INFINITY) || compareRows(a, b),
    );
    for (const current of rows) {
      if (current.placement === undefined) continue;
      const release = releaseForPlacement(working, operation.id, ctx, current.equipment);
      if (release === undefined) break successors;
      if (release === null) return horizonStop(order, current);
      if (cascadeOn && release.atMs === null) {
        stop = { row: current.displayNumber, jobOrderId: current.id, reason: 'horizon' };
        break;
      }
      const fixed = fixedReason(operation, current, ctx);
      const nextTimes = current.equipment
        ? current.machineTimes?.get(current.equipment)
        : undefined;
      const successor = nextTimes ? { ...current, ...nextTimes } : current;
      // A release violation already requires a move. Otherwise the saved cycle
      // decides whether the existing placement can stay.
      const mustMove =
        cascadeOn &&
        fixed === undefined &&
        release.atMs !== null &&
        !satisfiesRelease(current.placement, release, ctx);
      const minEndMs =
        release.atMs === null
          ? undefined
          : lastPieceForPlacement(working, mustMove ? successor : current, ctx);
      if (minEndMs === null) return horizonStop(order, current);
      const broken = ruleConflict(working, current, release, minEndMs, ctx);
      if (broken === undefined) continue;
      if (!cascadeOn || release.atMs === null) {
        conflicts.push(broken);
        continue;
      }
      if (fixed !== undefined) {
        conflicts.push(broken);
        stop = { row: current.displayNumber, jobOrderId: current.id, reason: fixed };
        break;
      }
      if (missingTool(current))
        return { moves: [], conflicts: [], refused: 'TOOL_UNAVAILABLE', order };
      const successorMinEndMs =
        nextTimes && !mustMove ? lastPieceForPlacement(working, successor, ctx) : minEndMs;
      if (successorMinEndMs === null) return horizonStop(order, current);
      const placed = placeWithBound(successor, release, successorMinEndMs, ctx);
      if (placed === null || current.equipment === undefined) {
        conflicts.push(broken);
        stop = { row: current.displayNumber, jobOrderId: current.id, reason: 'horizon' };
        break;
      }
      moves.push({
        jobOrderId: current.id,
        displayNumber: current.displayNumber,
        equipment: current.equipment,
        ...(current.placement !== undefined && { from: current.placement }),
        to: placed,
        ...(nextTimes && { setupS: nextTimes.plannedSetupS, runS: nextTimes.plannedRunS }),
        reason: 'cascade',
      });
      working = withPlacement(working, successor, current.equipment, placed);
      ctx = withOrder(context, working);
    }
  }

  // The moved row's own breaks, judged once its successors have moved: an overlap with a successor
  // the cascade carried away is no conflict, one with another order's row is.
  const movedRow = working.jobOrders.find((row) => row.id === moved.id);
  const overlap = overlapOf(span, moved.id, reservationsOn(ctx, equipment));
  if (overlap !== undefined) {
    conflicts.push({
      kind: 'OVERLAP',
      rows: [overlap.row.displayNumber, moved.displayNumber].sort(),
    });
  }
  if (ownRelease !== undefined && movedRow !== undefined) {
    const own = ruleConflict(working, movedRow, ownRelease, ownMinEndMs, ctx);
    if (own !== undefined) conflicts.push(own);
  }

  return {
    moves,
    ...(stop !== undefined && { stop }),
    conflicts,
    order: working,
  };
}
