// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatDuration,
  formatPlantDate,
  formatSpan,
  type Presentation,
} from '@northmes/contracts/format';
import type {
  EarlyOrder,
  GanttJobOrder,
  GanttOperation,
  GanttOrder,
  GanttSnapshot,
  JobOrderAnalysis,
  OrderAnalysis,
  Run,
  SavedSetup,
} from '../../gantt-data.ts';
import { orderNumbersText } from '../../gantt-draft.ts';
import { isNotPlaced } from '../../gantt-loaded.ts';
import { reservationText } from '../../reservation-text.ts';
import { jobQuantityText } from '../../stock-facts.ts';

/**
 * The rows of the order Gantt tree (plan 18, Rows and the tree): a run above its orders, and under
 * each order one row per job order. The tree has the same two levels, three under a run, whether an
 * operation has one job order or several.
 */
export type GanttRow = RunRow | OrderRow | JobOrderRow;

/** A level 1 row: an order, or a run with its orders under it (plan 18, Runs). */
export type Level1Row = RunRow | OrderRow;

/** What the run row shows: whether the run ends after its deadline, and its span. */
export interface RunAnalysis {
  readonly late: boolean;
  /** Elapsed seconds the run ends after its deadline; zero when on time. */
  readonly lateByS: number;
  readonly plannedStartMs?: number;
  readonly plannedEndMs?: number;
}

export interface RunRow {
  readonly kind: 'run';
  readonly id: string;
  readonly run: Run;
  /** The first order of the run, whose color the summary bar takes and which a click selects. */
  readonly order: GanttOrder;
  readonly orders: readonly GanttOrder[];
  readonly analysis: RunAnalysis;
  readonly subRows: readonly OrderRow[];
}

export interface OrderRow {
  /** The independent sort position points to the one row that draws the jobs. */
  readonly referenceTo?: string;
  readonly kind: 'order';
  readonly id: string;
  readonly order: GanttOrder;
  readonly analysis: OrderAnalysis | undefined;
  /** The run the order is in, when it is. */
  readonly runId?: string;
  /** The early flag of an order whose own deadline is later than its run's (ADR 0083 rule 5). */
  readonly early?: EarlyOrder;
  readonly subRows: readonly JobOrderRow[];
}

/** Which part of a split operation a job order is, counted in the row order: 1 of 2. */
export interface JobOrderPart {
  readonly index: number;
  readonly count: number;
}

export interface JobOrderRow {
  readonly kind: 'jobOrder';
  readonly id: string;
  readonly order: GanttOrder;
  readonly operation: GanttOperation;
  readonly jobOrder: GanttJobOrder;
  readonly analysis: JobOrderAnalysis | undefined;
  /** The part of its operation the row is, when the operation has more than one job order. */
  readonly part?: JobOrderPart;
  readonly subRows: readonly never[];
}

/** The ids of the rows: a run, an order and a job order by their own ids. */
export const rowIds = {
  run: (run: Run) => run.id,
  order: (order: GanttOrder) => order.id,
  jobOrder: (jobOrder: GanttJobOrder) => jobOrder.id,
};

/** One baseline for summaries, jobs and their link endpoints. */
export const rowHeightRem = { run: 2.5, order: 2.5, jobOrder: 2.5 } as const;

/** The workload lane's height, 40 px, in rem. */
export const laneHeightRem = 2.5;

/**
 * The autoplan order of the orders (plan 18): deadline instant, priority with null last, order
 * number by code units, then id.
 */
export function compareOrders(a: GanttOrder, b: GanttOrder): number {
  if (a.deadlineMs !== b.deadlineMs) return (a.deadlineMs ?? Infinity) - (b.deadlineMs ?? Infinity);
  if (a.priority !== b.priority) {
    if (a.priority === null) return 1;
    if (b.priority === null) return -1;
    return a.priority - b.priority;
  }
  if (a.number !== b.number) return a.number < b.number ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The original job keeps the operation number. Splits append .2, .3 and so on. */
function splitOrdinal(job: GanttJobOrder, operationNumber: string): number {
  return job.displayNumber.startsWith(`${operationNumber}.`)
    ? Number(job.displayNumber.slice(operationNumber.length + 1))
    : 1;
}

/** Job orders by planned start, unplaced last, then split number and id. */
function compareJobOrders(a: GanttJobOrder, b: GanttJobOrder, operationNumber: string): number {
  const aStart = a.placement?.setupStartMs;
  const bStart = b.placement?.setupStartMs;
  if (aStart !== bStart) {
    if (aStart === undefined) return 1;
    if (bStart === undefined) return -1;
    return aStart - bStart;
  }
  const ordinal = splitOrdinal(a, operationNumber) - splitOrdinal(b, operationNumber);
  if (ordinal) return ordinal;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function orderRowOf(snapshot: GanttSnapshot, order: GanttOrder, run: Run | undefined): OrderRow {
  const early = run?.early.find((each) => each.orderId === order.id);
  return {
    kind: 'order',
    id: rowIds.order(order),
    order,
    analysis: snapshot.analysis.orders[order.id],
    ...(run !== undefined && { runId: run.id }),
    ...(early !== undefined && { early }),
    subRows: [...order.operations]
      .sort((a, b) => a.sequence - b.sequence)
      .flatMap((operation) => {
        const jobOrders = order.jobOrders
          .filter((jobOrder) => jobOrder.operationId === operation.id)
          .sort((a, b) => compareJobOrders(a, b, operation.displayNumber));
        return jobOrders.map(
          (jobOrder, index): JobOrderRow => ({
            kind: 'jobOrder',
            id: rowIds.jobOrder(jobOrder),
            order,
            operation,
            jobOrder,
            analysis: snapshot.analysis.jobOrders[jobOrder.id],
            ...(jobOrders.length > 1 && { part: { index: index + 1, count: jobOrders.length } }),
            subRows: [],
          }),
        );
      }),
  };
}

/** The span and the late-by of a run over its orders' placed rows, against the run's deadline. */
function runAnalysisOf(run: Run, orders: readonly OrderRow[]): RunAnalysis {
  const span = summarySpan(orders.flatMap((order) => jobOrderRowsOf(order)));
  const lateByS = span === undefined ? 0 : Math.max(0, (span.toMs - run.deadlineMs) / 1000);
  return {
    late: lateByS > 0,
    lateByS,
    ...(span !== undefined && { plannedStartMs: span.fromMs, plannedEndMs: span.toMs }),
  };
}

/** The autoplan order over level 1 rows: a run sorts by its deadline and its first order's priority, number and id. */
function compareLevel1(a: Level1Row, b: Level1Row): number {
  const deadline = (row: Level1Row) =>
    row.kind === 'run' ? row.run.deadlineMs : (row.order.deadlineMs ?? Infinity);
  if (deadline(a) !== deadline(b)) return deadline(a) - deadline(b);
  return compareOrders(a.order, b.order);
}

/**
 * The tree of a snapshot: runs and the orders outside them in the autoplan order, a run's orders
 * under it, and under each order its job orders by their operation's sequence, then by start.
 */
export function buildGanttRows(snapshot: GanttSnapshot): Level1Row[] {
  const runs = snapshot.runs ?? [];
  const byId = new Map(snapshot.productionOrders.map((order) => [order.id, order]));
  const inRun = new Set(runs.flatMap((run) => run.orderIds));
  const rows: Level1Row[] = [];
  for (const run of runs) {
    const orders = run.orderIds.flatMap((id) => {
      const order = byId.get(id);
      return order === undefined ? [] : [order];
    });
    const [first] = orders;
    if (first === undefined) continue;
    const subRows = orders.map((order) => orderRowOf(snapshot, order, run));
    rows.push({
      kind: 'run',
      id: rowIds.run(run),
      run,
      order: first,
      orders,
      analysis: runAnalysisOf(run, subRows),
      subRows,
    });
  }
  for (const order of snapshot.productionOrders) {
    if (!inRun.has(order.id)) rows.push(orderRowOf(snapshot, order, undefined));
  }
  return rows.sort(compareLevel1);
}

/** Apply only after filtering and sorting, so each sibling list follows the active sort. */
export function familyRows(rows: Level1Row[]): Level1Row[] {
  if (!rows.some((row) => row.kind === 'order' && row.order.parentOrder)) return rows;
  const visible = new Set(rows.filter((row) => row.kind === 'order').map((row) => row.id));
  // Keep the child visible when its parent is outside the loaded pages or filter.
  const families = Map.groupBy(rows, (row) => {
    const parent = row.kind === 'order' ? row.order.parentOrder : undefined;
    return parent && visible.has(parent.id) ? parent.id : null;
  });
  const result: Level1Row[] = [];
  const visited = new Set<string>();
  function append(row: Level1Row) {
    if (visited.has(row.id)) return;
    visited.add(row.id);
    result.push(row);
    for (const child of families.get(row.id) ?? []) append(child);
  }
  for (const row of rows) {
    if (row.kind === 'order' && row.order.parentOrder && visible.has(row.order.parentOrder.id)) {
      result.push({ ...row, id: `reference:${row.id}`, referenceTo: row.id, subRows: [] });
    } else append(row);
  }
  // Pages loaded across two revisions can temporarily disagree on the root.
  for (const row of rows) append(row);
  return result;
}

/** Every job order of a snapshot without a placement, for the Not placed row. */
export function notPlacedRows(rows: readonly Level1Row[]): JobOrderRow[] {
  return rows.flatMap((row) => jobOrderRowsOf(row).filter((each) => isNotPlaced(each.jobOrder)));
}

/** The setup a run saves on a row, if any (ADR 0083 rule 4). */
export function savedSetupOf(snapshot: GanttSnapshot, jobOrderId: string): SavedSetup | undefined {
  for (const run of snapshot.runs ?? []) {
    const saved = run.savedSetups.find((each) => each.jobOrderId === jobOrderId);
    if (saved !== undefined) return saved;
  }
  return undefined;
}

/** "Run of Bracket L". */
export function runTitle(run: Run): string {
  return `Run of ${run.article}`;
}

/** "late by 2 days 16 h 45 min" for a late run, "on time" otherwise. */
export function runLatenessText(analysis: RunAnalysis): string {
  return analysis.late ? `late by ${formatDuration(analysis.lateByS)}` : 'on time';
}

/** "early by 7 days": the early flag of an order in a run. */
export function earlyText(early: EarlyOrder): string {
  return `early by ${formatDuration(early.earlyByS)}`;
}

/**
 * The span of a summary row: from the earliest setup start to the latest end of its placed rows.
 * A row whose placement awaits its time chunk counts its order's span from the row list, so a
 * summary bar shows before its job orders load (ADR 0089).
 */
export function summarySpan(
  rows: readonly JobOrderRow[],
): { readonly fromMs: number; readonly toMs: number } | undefined {
  let fromMs: number | undefined;
  let toMs: number | undefined;
  for (const { jobOrder, order } of rows) {
    const span =
      jobOrder.placement !== undefined
        ? { fromMs: jobOrder.placement.setupStartMs, toMs: jobOrder.placement.endMs }
        : jobOrder.awaitingPlacement === true
          ? order.span
          : undefined;
    if (span === undefined) continue;
    fromMs = fromMs === undefined ? span.fromMs : Math.min(fromMs, span.fromMs);
    toMs = toMs === undefined ? span.toMs : Math.max(toMs, span.toMs);
  }
  return fromMs === undefined || toMs === undefined ? undefined : { fromMs, toMs };
}

/** The span of a run or an order row's summary bar. */
export function rowSpan(
  row: RunRow | OrderRow,
): { readonly fromMs: number; readonly toMs: number } | undefined {
  return summarySpan(jobOrderRowsOf(row));
}

/** The job order rows under a run or an order. */
export function jobOrderRowsOf(row: RunRow | OrderRow): JobOrderRow[] {
  if (row.kind === 'run') return row.subRows.flatMap((order) => jobOrderRowsOf(order));
  return [...row.subRows];
}

/**
 * The row a selected order stands for: its run when it is in one, since a click on a run row
 * selects the run's first order, else the order itself.
 */
export function selectionRowOf(
  row: GanttRow | undefined,
  rowById: ReadonlyMap<string, GanttRow>,
): GanttRow | undefined {
  if (row?.kind !== 'order' || row.runId === undefined) return row;
  return rowById.get(row.runId) ?? row;
}

/**
 * What Zoom to fit fits on the Gantt (ADR 0089, Zoom levels): a row's span, which for a run or an
 * order runs from its first setup start to its last end, and its name; with no row, every loaded
 * row. A row with nothing placed has no span.
 */
export function fitTargetOf(
  row: GanttRow | undefined,
  rows: readonly Level1Row[],
): {
  readonly span: { readonly fromMs: number; readonly toMs: number } | undefined;
  readonly name: string;
} {
  if (row === undefined) {
    return {
      span: summarySpan(rows.flatMap((each) => jobOrderRowsOf(each))),
      name: 'every loaded row',
    };
  }
  if (row.kind === 'jobOrder') {
    const { placement } = row.jobOrder;
    return {
      span:
        placement === undefined
          ? undefined
          : { fromMs: placement.setupStartMs, toMs: placement.endMs },
      name: `job order ${row.jobOrder.displayNumber}`,
    };
  }
  const name = row.kind === 'run' ? `the run of ${row.run.article}` : `order ${row.order.number}`;
  return { span: rowSpan(row), name };
}

/** The planned seconds of a row, or the sum over a summary row's job orders. */
export function workingSecondsOf(row: GanttRow): number {
  if (row.kind === 'jobOrder') return row.jobOrder.plannedSetupS + row.jobOrder.plannedRunS;
  return jobOrderRowsOf(row).reduce(
    (sum, each) => sum + each.jobOrder.plannedSetupS + each.jobOrder.plannedRunS,
    0,
  );
}

/** "late by 15 h 15 min" for a late order, "on time" otherwise. */
export function latenessText(analysis: OrderAnalysis | undefined): string {
  if (analysis?.slackElapsedS === undefined) return 'deadline unknown';
  return analysis.late ? `late by ${formatDuration(-analysis.slackElapsedS)}` : 'on time';
}

/**
 * The accessible name of a summary bar (plan 18, Additions the core needs): the row header plus
 * the span and, for an order, whether it is on time: "Order 1001, Tue 3 Nov 11:30 to Thu 5 Nov
 * 10:45, on time".
 */
export function summaryName(
  row: RunRow | OrderRow,
  timeZone: string,
  formats: Presentation,
): string {
  const span = rowSpan(row);
  const spanText = span === undefined ? 'not placed' : formatSpan(span.fromMs, span.toMs, timeZone);
  if (row.kind === 'run') {
    return `${runTitle(row.run)}, ${orderNumbersText(row.run.orderNumbers)}, ${spanText}, ${runLatenessText(row.analysis)}`;
  }
  const timing =
    row.order.deadlineMs !== undefined && row.analysis?.plannedEndMs === undefined
      ? 'planned end unknown'
      : latenessText(row.analysis);
  const reserved = row.order.jobOrders.find((job) => job.takenAt);
  const lock = reserved ? `, Soft lock: ${reservationText(reserved, timeZone, formats)}` : '';
  return `Order ${row.order.number}, ${spanText}, ${timing}${lock}`;
}

/** The words of a status, as the board draws them. */
export function statusLabel(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

/** "600 pcs": the quantity in the stock unit; G1 counts pieces. */
export function quantityText(
  quantity: number | Pick<GanttJobOrder, 'quantity' | 'quantityText'>,
): string {
  return typeof quantity === 'number' ? `${quantity} pcs` : jobQuantityText(quantity);
}

/** The run's accessible description: quantity, orders and the deadline date. */
export function runSubtext(row: RunRow, timeZone: string): string {
  const quantity = row.orders.reduce((sum, order) => sum + order.quantity, 0);
  return `${quantityText(quantity)}, orders ${orderNumbersText(row.run.orderNumbers)}, deadline ${formatPlantDate(row.run.deadlineMs, timeZone)}`;
}

/** The quantity, deadline date and status that follow the article in the order header. */
export function orderSubtext(order: GanttOrder, timeZone: string): string {
  const date =
    order.deadlineMs === undefined ? 'unknown' : formatPlantDate(order.deadlineMs, timeZone);
  return `${quantityText(order)}, deadline ${date}, ${statusLabel(order.status)}`;
}

/** The title of a job order row: its operation's number and name, and its part when split, "1003.10 Turn (1 of 2)". */
export function jobOrderTitle(row: JobOrderRow): string {
  const title = `${row.operation.displayNumber} ${row.operation.name}`;
  return row.part === undefined ? title : `${title} (${row.part.index} of ${row.part.count})`;
}

/** The job order's accessible description: machine or "Not placed", quantity and status. */
export function jobOrderSubtext(
  jobOrder: GanttJobOrder,
  machineName: (code: string | undefined) => string,
): string {
  const where = isNotPlaced(jobOrder) ? 'Not placed' : machineName(jobOrder.equipment);
  return `${where}, ${quantityText(jobOrder)}, ${statusLabel(jobOrder.status)}`;
}

/**
 * The machines an operation allows besides the job order's own, by name, "Mill 1"; none when the
 * job order's machine is the only one.
 */
export function otherAllowedMachinesText(
  operation: GanttOperation,
  jobOrder: GanttJobOrder,
  machineName: (code: string) => string,
): string | undefined {
  const others = operation.allowedEquipment.filter((code) => code !== jobOrder.equipment);
  return others.length === 0 ? undefined : others.map(machineName).join(', ');
}
