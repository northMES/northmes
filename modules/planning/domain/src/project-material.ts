// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  compareCodeUnits,
  type PlanJobOrder,
  type PlanOperation,
  type PlanOrder,
} from './plan-context.ts';

export interface MaterialOrder extends Pick<PlanOrder, 'id'> {
  readonly operations: readonly Pick<PlanOperation, 'id' | 'sequence'>[];
  readonly jobOrders: readonly Pick<PlanJobOrder, 'id' | 'operationId' | 'placement'>[];
}

interface StockBalance {
  readonly articleId: string;
  readonly warehouseId: string;
  /** Signed stock units as numeric(18,6) text. */
  readonly quantity: string;
}

export type MaterialMovement = StockBalance & {
  readonly id: string;
  readonly erpMs: number;
} & (
    | {
        readonly kind: 'consumption';
        readonly productionOrderId: string;
        readonly operationIds: readonly string[];
      }
    | { readonly kind: 'output'; readonly productionOrderId: string }
    | { readonly kind: 'purchase' | 'customerDemand' | 'transferIn' | 'transferOut' }
  );

export interface MaterialStock {
  readonly warehouseIds: readonly string[];
  readonly balances: readonly StockBalance[];
  readonly movements: readonly MaterialMovement[];
}

export interface MaterialStep {
  readonly movementId: string;
  readonly articleId: string;
  readonly atMs: number;
  readonly balance: string;
}

export interface MaterialWarning extends MaterialStep {
  readonly jobOrderId: string;
}

/** Stock arithmetic uses integer millionths, including for negative movements. */
export function stockUnits(quantity: string): bigint {
  if (!/^-?\d{1,12}(?:\.\d{1,6})?$/.test(quantity)) throw new RangeError('Invalid stock quantity');
  const [whole, fraction = ''] = quantity.split('.');
  return BigInt(whole + fraction.padEnd(6, '0'));
}

export function stockQuantity(value: bigint): string {
  const digits = (value < 0n ? -value : value).toString().padStart(7, '0');
  return `${value < 0n ? '-' : ''}${digits.slice(0, -6)}.${digits.slice(-6)}`;
}

/** A partial split cannot establish the operation's full interval. */
export function materialTiming<Row extends MaterialOrder['jobOrders'][number]>(
  rows: readonly Row[],
) {
  let first: Row | undefined;
  let endMs = -Infinity;
  for (const row of rows) {
    if (!row.placement) return undefined;
    if (!first?.placement || row.placement.setupStartMs < first.placement.setupStartMs) first = row;
    endMs = Math.max(endMs, row.placement.endMs);
  }
  return first?.placement && { first, setupStartMs: first.placement.setupStartMs, endMs };
}

interface IndexedOperation {
  readonly rank: number;
  readonly rows: MaterialOrder['jobOrders'];
  readonly timing: ReturnType<typeof materialTiming>;
}

function indexOrder(order: MaterialOrder) {
  const jobs = new Map<string, MaterialOrder['jobOrders'][number][]>();
  for (const row of order.jobOrders) {
    const group = jobs.get(row.operationId);
    if (group) group.push(row);
    else jobs.set(row.operationId, [row]);
  }
  const operations = [...order.operations].sort(
    (a, b) => a.sequence - b.sequence || compareCodeUnits(a.id, b.id),
  );
  const byId = new Map<string, IndexedOperation>();
  for (const [rank, { id }] of operations.entries()) {
    const rows = jobs.get(id) ?? [];
    rows.sort((a, b) => compareCodeUnits(a.id, b.id));
    byId.set(id, { rank, rows, timing: materialTiming(rows) });
  }
  const last = operations.at(-1);
  return { byId, endMs: last && byId.get(last.id)?.timing?.endMs };
}

function dateMovement(
  movement: MaterialMovement,
  orders: ReadonlyMap<string, ReturnType<typeof indexOrder>>,
) {
  const order =
    'productionOrderId' in movement ? orders.get(movement.productionOrderId) : undefined;
  if (movement.kind === 'output') return { dueMs: order?.endMs ?? movement.erpMs, rows: [] };
  if (!order || movement.kind !== 'consumption') return { dueMs: movement.erpMs, rows: [] };
  let first: IndexedOperation | undefined;
  for (const id of movement.operationIds) {
    const candidate = order.byId.get(id);
    if (candidate && (!first || candidate.rank < first.rank)) first = candidate;
  }
  return { dueMs: first?.timing?.setupStartMs ?? movement.erpMs, rows: first?.rows ?? [] };
}

/** Re-date confirmed movements against the supplied plan, including any draft placements. */
export function projectMaterial(
  placements: readonly MaterialOrder[],
  stock: MaterialStock,
  nowMs: number,
) {
  const orders = new Map(placements.map((order) => [order.id, indexOrder(order)]));
  const mapped = new Set(stock.warehouseIds);
  const balances = new Map<string, bigint>();
  for (const row of stock.balances) {
    if (!mapped.has(row.warehouseId)) continue;
    balances.set(row.articleId, (balances.get(row.articleId) ?? 0n) + stockUnits(row.quantity));
  }
  const seen = new Set<string>();
  const dated = [];
  for (const movement of stock.movements) {
    if (seen.has(movement.id)) throw new RangeError('Duplicate movement id');
    seen.add(movement.id);
    const quantity = stockUnits(movement.quantity);
    const incoming =
      movement.kind === 'purchase' || movement.kind === 'output' || movement.kind === 'transferIn';
    if (incoming ? quantity <= 0n : quantity >= 0n) throw new RangeError('Invalid movement sign');
    if (!mapped.has(movement.warehouseId)) continue;
    const { dueMs, rows } = dateMovement(movement, orders);
    dated.push({ movement, rows, atMs: Math.max(nowMs, dueMs), quantity, incoming });
  }
  dated.sort(
    (a, b) =>
      a.atMs - b.atMs ||
      Number(b.incoming) - Number(a.incoming) ||
      compareCodeUnits(a.movement.id, b.movement.id),
  );
  const warnings: MaterialWarning[] = [];
  const steps = dated.map(({ movement, rows, atMs, quantity }) => {
    const { articleId, id } = movement;
    const balance = (balances.get(articleId) ?? 0n) + quantity;
    balances.set(articleId, balance);
    const step = { movementId: id, articleId, atMs, balance: stockQuantity(balance) };
    if (movement.kind === 'consumption' && balance < 0n) {
      for (const row of rows) warnings.push({ ...step, jobOrderId: row.id });
    }
    return step;
  });
  return { steps, warnings };
}
