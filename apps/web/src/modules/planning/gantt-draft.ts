// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The planner's draft on the order Gantt (plan 18, Moves on the order Gantt; Resolving
// a break in the draft): the moves a planner made, each through the domain's cascade, the snapshot
// with them applied, and the conflicts the draft creates with the actions that fit each one.
import { formatDuration, formatPlantDateTime } from '@northmes/contracts/format';
import {
  type CascadeOptions,
  type CascadeResult,
  type Conflict,
  cascade,
  combineIntoRun,
  type JobOrderSpan,
  type Move,
  type MoveReason,
  type MoveRefusal,
  type PlacedMove,
  type Run,
  type RunRefusal,
  type RunResult,
} from '@northmes/planning-domain';
import {
  analyzeGantt,
  type GanttSnapshotBase,
  moveRangeOf,
  placementWithSegments,
  planContextOf,
} from './gantt-analysis.ts';
import type { ConstraintCode, GanttJobOrder, GanttOrder, GanttSnapshot } from './gantt-data.ts';

function withTool(row: GanttJobOrder, toolId: string | null | undefined): GanttJobOrder {
  if (toolId === undefined || toolId === row.toolId) return row;
  return { ...row, toolId, ...(row.timesForTool && { machineTimes: row.timesForTool(toolId) }) };
}

export function orderWithTool(
  order: GanttOrder,
  move: { jobOrderId: string; toolId?: string | null | undefined },
): GanttOrder {
  if (move.toolId === undefined) return order;
  return {
    ...order,
    jobOrders: order.jobOrders.map((row) =>
      row.id === move.jobOrderId ? withTool(row, move.toolId) : row,
    ),
  };
}

export interface DraftStatus {
  readonly status?: string;
  readonly operationLocked?: boolean;
  readonly changedByName?: string | null;
  readonly holderName?: string | null;
  readonly takenAt?: string | null;
  readonly expiresAt?: string | null;
  readonly holderId?: string | null;
  readonly heldByOther?: boolean;
  readonly holderIsMe?: boolean;
}

/** One draft change: a job order from its committed span to its draft span (plan 07, Drafts). */
export interface DraftChange extends DraftStatus {
  readonly baseVersion?: number;
  readonly equipmentId?: string;
  readonly toolId?: string | null;
  readonly jobOrderId: string;
  readonly displayNumber: string;
  readonly orderId: string;
  readonly equipment: string;
  /** The committed span; none for a row that was unplaced. */
  readonly from?: JobOrderSpan;
  readonly to: JobOrderSpan;
  readonly reason: MoveReason;
  /** The run the change belongs to; the My draft list folds such changes into the run's line. */
  readonly runId?: string;
  /** The planned setup the change sets: zero for a setup the run saves (ADR 0083). */
  readonly setupS?: number;
  readonly runS?: number;
}

export interface DraftSplit extends DraftStatus {
  readonly review?: {
    readonly version: number;
    readonly quantity: string;
    readonly remaining: string | undefined;
  };
  readonly jobOrderId: string;
  readonly newJobOrderId: string;
  readonly baseVersion: number;
  readonly displayNumber: string;
  readonly orderId: string;
  readonly quantity: string;
}

export interface GanttDraft {
  readonly splits?: readonly DraftSplit[];
  readonly changes: readonly DraftChange[];
  /** The runs the planner combined in this draft (ADR 0083). */
  readonly runs: readonly Run[];
}

export const emptyDraft: GanttDraft = { changes: [], runs: [] };

/**
 * The code of a draft conflict: a broken constraint line, or `PAST` for a draft row whose setup
 * start passed while it waited, which Save lists for a confirmation with a reason (ADR 0089).
 */
export type DraftConflictCode = ConstraintCode | 'PAST' | 'PRECEDENCE';

/** A conflict the draft creates, as the My draft list shows it, with the rows its actions act on. */
export interface DraftConflict {
  readonly code: DraftConflictCode;
  readonly orderId: string;
  /** The two rows, the earlier first, by display number. */
  readonly rows: readonly [string, string];
  /** The move or split that caused the conflict. Only moves support Move back. */
  readonly draftRow: string;
  /** The later row of a precedence break, whose order Cascade from here walks. */
  readonly laterRow: string;
  readonly clearsAtMs?: number;
  /** "1003.20 starts 45 min before its release from 1003.10; clears at Wed 4 Nov 13:30". */
  readonly text: string;
}

/** The source jobs of pending moves and splits. */
export function draftRowIds(draft: GanttDraft): ReadonlySet<string> {
  return new Set([...draft.changes, ...(draft.splits ?? [])].map((change) => change.jobOrderId));
}

/**
 * The snapshot with the draft applied: every changed row at its draft span on its draft machine,
 * its segments laid over the calendar, and the analysis computed again over the result, so the
 * floats, links, constraint lists and workload follow the draft (plan 18).
 */
export function applyDraft(
  committed: GanttSnapshot,
  draft: GanttDraft,
  range: { readonly fromMs: number; readonly toMs: number } = {
    fromMs: committed.nowMs,
    toMs: committed.fenceMs,
  },
): GanttSnapshot {
  const pendingSplits = new Set(draft.splits?.map((split) => split.jobOrderId));
  const splitQuantities = pendingSplits.size
    ? new Map(draft.splits?.map((split) => [split.jobOrderId, split.quantity]))
    : undefined;
  if (draft.changes.length === 0 && draft.runs.length === 0) {
    if (!splitQuantities) return committed;
    return {
      ...committed,
      pendingSplits,
      analysis: analyzeGantt(committed, range, undefined, splitQuantities),
    };
  }
  const context = planContextOf(committed, {
    fromMs: range.fromMs,
    toMs: draft.changes.reduce((end, change) => Math.max(end, change.to.endMs), range.toMs),
  });
  const byRow = new Map(draft.changes.map((change) => [change.jobOrderId, change]));
  const productionOrders: GanttOrder[] = committed.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((row) => {
      const change = byRow.get(row.id);
      if (change === undefined) return row;
      const selected = withTool(row, change.toolId);
      const times = selected.machineTimes?.get(change.equipment);
      const plannedSetupS = change.setupS ?? times?.plannedSetupS ?? row.plannedSetupS;
      const plannedRunS = change.runS ?? times?.plannedRunS ?? row.plannedRunS;
      return {
        ...selected,
        rates: times?.rates ?? row.rates,
        equipment: change.equipment,
        plannedSetupS,
        plannedRunS,
        placement: placementWithSegments(
          { plannedSetupS, plannedRunS },
          change.to,
          context.availability[change.equipment] ?? [],
        ),
      };
    }),
  }));
  const base: GanttSnapshotBase = { ...committed, productionOrders, runs: draft.runs };
  return {
    ...base,
    pendingSplits,
    analysis: analyzeGantt(base, range, new Set(byRow.keys()), splitQuantities),
  };
}

/** The draft with the moves of a cascade or a run added; a row already in the draft keeps its committed origin. */
function withMoves(
  draft: GanttDraft,
  orderOf: (jobOrderId: string) => string,
  moves: readonly (PlacedMove & { toolId?: string | null })[],
  runId?: string,
): GanttDraft {
  const changes = [...draft.changes];
  for (const move of moves) {
    const index = changes.findIndex((change) => change.jobOrderId === move.jobOrderId);
    const existing = changes[index];
    const setupS =
      move.setupS ?? (existing?.equipment === move.equipment ? existing.setupS : undefined);
    const runS = move.runS ?? (existing?.equipment === move.equipment ? existing.runS : undefined);
    const change: DraftChange = {
      jobOrderId: move.jobOrderId,
      displayNumber: move.displayNumber,
      orderId: orderOf(move.jobOrderId),
      equipment: move.equipment,
      ...(move.toolId !== undefined
        ? { toolId: move.toolId }
        : existing?.toolId !== undefined && { toolId: existing.toolId }),
      ...((existing?.from ?? move.from) !== undefined && { from: existing?.from ?? move.from }),
      to: move.to,
      reason:
        existing !== undefined && existing.reason !== 'cascade' && move.reason === 'cascade'
          ? existing.reason
          : move.reason,
      ...((runId ?? existing?.runId) !== undefined && { runId: runId ?? existing?.runId }),
      ...(setupS !== undefined && { setupS }),
      ...(runS !== undefined && { runS }),
    };
    if (
      existing !== undefined &&
      existing.equipment === change.equipment &&
      existing.toolId === change.toolId &&
      existing.to.setupStartMs === change.to.setupStartMs &&
      existing.to.runStartMs === change.to.runStartMs &&
      existing.to.endMs === change.to.endMs &&
      existing.setupS === change.setupS &&
      existing.runS === change.runS &&
      existing.runId === change.runId &&
      existing.reason === change.reason
    )
      continue;
    if (index >= 0) changes[index] = change;
    else changes.push(change);
  }
  // A cascade that leaves every row in place must not replace the redo stack.
  if (changes.every((change, index) => change === draft.changes[index])) return draft;
  return { ...draft, changes };
}

/**
 * A move written into the draft (plan 18, Cascade rule 7): the cascade runs over the committed
 * plan with the draft applied, and every move it returns becomes a draft change. A refused move
 * leaves the draft as it was; the result says why.
 */
export function moveInDraft(
  committed: GanttSnapshot,
  draft: GanttDraft,
  move: Move & { toolId?: string | null | undefined },
  options: CascadeOptions = {},
): {
  readonly draft: GanttDraft;
  readonly result: Omit<CascadeResult, 'refused'> & {
    readonly refused?: MoveRefusal | 'SPLIT_PENDING';
  };
} {
  const applied = applyDraft(committed, draft);
  const order = applied.productionOrders.find((each) =>
    each.jobOrders.some((row) => row.id === move.jobOrderId),
  );
  if (order === undefined) {
    throw new Error(`No job order ${move.jobOrderId} in the plan`);
  }
  const context = planContextOf(applied, moveRangeOf(applied, move.setupStartMs, move.jobOrderId));
  const selected = orderWithTool(order, move);
  const result = cascade(selected, move, context, options);
  if (result.moves.some((m) => applied.pendingSplits?.has(m.jobOrderId)))
    return { draft, result: { moves: [], conflicts: [], order, refused: 'SPLIT_PENDING' } };
  if (result.refused !== undefined || result.moves.length === 0) return { draft, result };
  return {
    draft: withMoves(draft, () => order.id, movesWithTools(selected, result.moves)),
    result,
  };
}

function movesWithTools(order: GanttOrder, moves: readonly PlacedMove[]) {
  const tools = new Map(order.jobOrders.map((row) => [row.id, row.toolId]));
  return moves.map((placed) => {
    const toolId = tools.get(placed.jobOrderId);
    return toolId === undefined ? placed : { ...placed, toolId };
  });
}

/** The display numbers of a conflict line, as its text names the rows. */
export function conflictText(
  timeZone: string,
  code: DraftConflictCode,
  rows: readonly [string, string],
  clearsAtMs: number | undefined,
  beforeByS: number | undefined,
): string {
  const at = (ms: number) => formatPlantDateTime(ms, timeZone);
  const clears = clearsAtMs === undefined ? '' : `; clears at ${at(clearsAtMs)}`;
  switch (code) {
    case 'LEAD_TIME':
    case 'SEND_AHEAD':
      return beforeByS === undefined
        ? `${rows[1]} starts before its release from ${rows[0]}${clears}`
        : `${rows[1]} starts ${formatDuration(beforeByS)} before its release from ${rows[0]}${clears}`;
    case 'LAST_PIECE':
      return `${rows[1]} ends before the last piece of ${rows[0]}${clears}`;
    case 'OVERLAP':
      return `${rows[0]} and ${rows[1]} overlap on the same machine`;
    case 'CLOSED_TIME':
      return `${rows[1]} has work in closed time`;
    default:
      return `${rows[1]}: ${code}`;
  }
}

/**
 * The conflicts the draft creates (plan 18, Resolving a break in the draft): every broken
 * precedence or overlap line of a draft row, or of a row whose predecessor or machine neighbour is
 * a draft row, one line per conflict with the two rows, the rule and the instant that clears it.
 * The list equals what validate() finds for the draft over the committed rows. A draft row whose
 * setup start has passed while it waited lists a `PAST` line first, which no instant clears
 * (ADR 0089, Time before now).
 */
export function draftConflicts(applied: GanttSnapshot, draft: GanttDraft): DraftConflict[] {
  const moveIds = new Set(draft.changes.map((change) => change.jobOrderId));
  const splitIds = new Set(draft.splits?.map((split) => split.jobOrderId));
  const conflicts: DraftConflict[] = draft.changes
    .filter((change) => change.to.setupStartMs < applied.nowMs)
    .map((change) => ({
      code: 'PAST',
      orderId: change.orderId,
      rows: [change.displayNumber, change.displayNumber],
      draftRow: change.jobOrderId,
      laterRow: change.jobOrderId,
      text: `${change.displayNumber} starts at ${formatPlantDateTime(change.to.setupStartMs, applied.plant.timeZone)}, before now`,
    }));
  const seen = new Set<string>();
  for (const order of applied.productionOrders) {
    for (const row of order.jobOrders) {
      const lines = applied.analysis.jobOrders[row.id]?.constraints ?? [];
      for (const line of lines) {
        if (line.holds || line.code === undefined) continue;
        if (line.splitSourceId !== undefined) {
          const split = draft.splits?.find((item) => item.jobOrderId === line.splitSourceId);
          if (split)
            conflicts.push({
              code: line.code,
              orderId: order.id,
              rows: [split.displayNumber, row.displayNumber],
              draftRow: split.jobOrderId,
              laterRow: row.id,
              text: line.text,
            });
          continue;
        }
        if (
          !['LEAD_TIME', 'SEND_AHEAD', 'LAST_PIECE', 'OVERLAP', 'CLOSED_TIME'].includes(line.code)
        )
          continue;
        const other = line.involves?.[0];
        const otherRow =
          other === undefined
            ? undefined
            : applied.productionOrders
                .flatMap((each) => each.jobOrders)
                .find((each) => each.displayNumber === other);
        const involved = [row.id, otherRow?.id].filter((id): id is string => id !== undefined);
        // A shorter successor can finish before its predecessor's last piece.
        // Prefer a move when one of the two jobs can still be moved back.
        const draftRow =
          involved.find((id) => moveIds.has(id)) ??
          (line.code === 'LAST_PIECE' && splitIds.has(row.id) ? row.id : undefined);
        if (draftRow === undefined) continue;
        const pair: [string, string] =
          line.code === 'OVERLAP'
            ? ([row.displayNumber, other ?? ''].sort() as [string, string])
            : [other ?? '', row.displayNumber];
        const key = `${line.code}:${pair.join(':')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const release = applied.analysis.jobOrders[row.id]?.release;
        const placement = row.placement;
        const boundStart =
          placement === undefined
            ? undefined
            : applied.settings.retoolOverlapsLeadTime
              ? placement.runStartMs
              : placement.setupStartMs;
        const clearsAtMs = line.clearsAtMs;
        const beforeByS =
          release !== undefined && boundStart !== undefined
            ? (release.atMs - boundStart) / 1000
            : undefined;
        conflicts.push({
          code: line.code,
          orderId: order.id,
          rows: pair,
          draftRow,
          laterRow: row.id,
          ...(clearsAtMs !== undefined && { clearsAtMs }),
          text: conflictText(applied.plant.timeZone, line.code, pair, clearsAtMs, beforeByS),
        });
      }
    }
  }
  return conflicts;
}

/**
 * Cascade from here (plan 18, Resolving a break in the draft): the cascade of the conflict's order
 * from the earlier row at its draft position, so the later rows move under their release and the
 * line disappears. Only rows that move, or that the draft already holds, become changes; a refused
 * cascade (the earlier row is locked, started or held) leaves the draft as it was and says why.
 */
export function cascadeFromHere(
  committed: GanttSnapshot,
  draft: GanttDraft,
  conflict: DraftConflict,
): {
  readonly draft: GanttDraft;
  readonly refused?: MoveRefusal | 'SPLIT_PENDING' | 'UNAVAILABLE';
} {
  const applied = applyDraft(committed, draft);
  const order = applied.productionOrders.find((each) => each.id === conflict.orderId);
  const earlier = order?.jobOrders.find((row) => row.displayNumber === conflict.rows[0]);
  if (order === undefined || earlier?.placement === undefined) return { draft };
  const context = planContextOf(
    applied,
    moveRangeOf(applied, earlier.placement.setupStartMs, earlier.id),
  );
  const result = cascade(
    order,
    {
      jobOrderId: earlier.id,
      setupStartMs: earlier.placement.setupStartMs,
      equipment: earlier.equipment,
    },
    context,
    { cascade: true },
  );
  if (result.refused !== undefined) return { draft, refused: result.refused };
  if (result.stop?.reason === 'horizon') return { draft, refused: 'UNAVAILABLE' };
  const inDraft = draftRowIds(draft);
  const moved = result.moves.filter((move) => {
    if (inDraft.has(move.jobOrderId)) return true;
    const row = order.jobOrders.find((each) => each.id === move.jobOrderId);
    const span = row?.placement;
    return (
      span === undefined ||
      row?.equipment !== move.equipment ||
      span.setupStartMs !== move.to.setupStartMs ||
      span.endMs !== move.to.endMs
    );
  });
  if (moved.some((m) => applied.pendingSplits?.has(m.jobOrderId)))
    return { draft, refused: 'SPLIT_PENDING' };
  return { draft: withMoves(draft, () => order.id, movesWithTools(order, moved)) };
}

/**
 * Move back (plan 18, Resolving a break in the draft): the draft without the change that caused
 * the conflict; for a row a run placed, the run and its moves go (ADR 0083 rule 7).
 */
export function moveBack(draft: GanttDraft, conflict: DraftConflict): GanttDraft {
  const move = draft.changes.find((change) => change.jobOrderId === conflict.draftRow);
  if (!move) return draft;
  const { runId } = move;
  return runId === undefined
    ? discardChange(draft, conflict.draftRow)
    : splitRunInDraft(draft, runId);
}

/** The draft without one row's change. */
export function discardChange(draft: GanttDraft, jobOrderId: string): GanttDraft {
  if (draft.splits?.some((split) => split.jobOrderId === jobOrderId)) {
    return { ...draft, splits: draft.splits.filter((split) => split.jobOrderId !== jobOrderId) };
  }
  if (!draft.changes.some((change) => change.jobOrderId === jobOrderId)) return draft;
  return {
    ...draft,
    changes: draft.changes.filter((change) => change.jobOrderId !== jobOrderId),
  };
}

/** The changes the My draft list counts: a run is one change, its moves are inside it (plan 18, Runs). */
export function draftChangeCount(draft: GanttDraft): number {
  return (
    draft.changes.filter((change) => change.runId === undefined).length +
    draft.runs.length +
    (draft.splits?.length ?? 0)
  );
}

/**
 * Why the selected orders cannot be combined: the domain's refusals, and `IN_RUN` for an order that
 * is already in a run of the draft or of the plan, which only the draft knows of.
 */
export type CombineRefusal = RunRefusal | 'IN_RUN';

/** The run the review step shows: the domain's result, or a refusal the draft adds. */
export type RunPreview = Omit<RunResult, 'refused'> & { readonly refused?: CombineRefusal };

/**
 * The run of the selected orders as the review step shows it (plan 18, The review step): the
 * domain's combineIntoRun over the plan with the draft applied, without writing anything.
 */
export function runPreview(
  committed: GanttSnapshot,
  draft: GanttDraft,
  orderIds: readonly string[],
): RunPreview {
  const applied = applyDraft(committed, draft);
  const orders = applied.productionOrders.filter((order) => orderIds.includes(order.id));
  // An order already in a run, the draft's or a committed one, joins no other (ADR 0083 rule 1).
  const runs = [...(committed.runs ?? []), ...draft.runs];
  const taken = [...orders]
    .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0))
    .find((order) => runs.some((run) => run.orderIds.includes(order.id)));
  if (taken !== undefined) {
    return {
      moves: [],
      conflicts: [],
      stops: [],
      refused: 'IN_RUN',
      refusedBy: taken.number,
      orders,
      late: false,
      lateByS: 0,
    };
  }
  const context = planContextOf(applied, { fromMs: applied.nowMs, toMs: applied.fenceMs });
  return combineIntoRun(orders, context);
}

/**
 * Combine into a run (ADR 0083 rule 8): the run becomes a record of the draft and every move it
 * made a change of the run, so the My draft list shows one line. A refusal leaves the draft as it
 * was; the result says why.
 */
export function combineInDraft(
  committed: GanttSnapshot,
  draft: GanttDraft,
  orderIds: readonly string[],
): { readonly draft: GanttDraft; readonly result: RunPreview } {
  const result = runPreview(committed, draft, orderIds);
  const run = result.run;
  if (result.refused !== undefined || run === undefined) return { draft, result };
  const orderOf = (jobOrderId: string) =>
    committed.productionOrders.find((order) => order.jobOrders.some((row) => row.id === jobOrderId))
      ?.id ?? '';
  const withRun = withMoves(draft, orderOf, result.moves, run.id);
  return { draft: { changes: withRun.changes, runs: [...draft.runs, run] }, result };
}

/** Split run (ADR 0083 rule 7): a run of the draft goes with its moves, so the orders are separate again. */
export function splitRunInDraft(draft: GanttDraft, runId: string): GanttDraft {
  if (!draft.runs.some((run) => run.id === runId)) return draft;
  return {
    changes: draft.changes.filter((change) => change.runId !== runId),
    runs: draft.runs.filter((run) => run.id !== runId),
  };
}

/** "1001 and 1005", "1001, 1004 and 1005". */
export function orderNumbersText(numbers: readonly string[]): string {
  if (numbers.length <= 1) return numbers.join('');
  return `${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`;
}

/** "1001 and 1005, 2 rows moved, 1 retool saved": what the run did, for its line and its announcement. */
export function runSummary(draft: GanttDraft, run: Run): string {
  const moved = draft.changes.filter((change) => change.runId === run.id).length;
  const saved = run.savedSetups.length;
  return `${orderNumbersText(run.orderNumbers)}, ${moved === 1 ? '1 row moved' : `${moved} rows moved`}, ${saved === 1 ? '1 retool saved' : `${saved} retools saved`}`;
}

/** The words of a conflict the domain reports, as the review step and the My draft list show them. */
export function conflictWords(timeZone: string, conflict: Conflict): string {
  const [first = '', second = ''] = conflict.rows;
  if (conflict.kind === 'FROZEN_WINDOW') return `${first} starts inside the frozen window`;
  return conflictText(timeZone, conflict.kind, [first, second], conflict.clearsAtMs, undefined);
}
