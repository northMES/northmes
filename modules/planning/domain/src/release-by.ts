// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { addWork } from './calendar/windows.ts';
import { runSecondsFor } from './duration.ts';
import {
  availabilityOn,
  type PlanContext,
  type PlanOrder,
  rowsOfOperation,
} from './plan-context.ts';
import { leadForward, predecessorOf, releaseOf } from './release.ts';

interface ReleaseCounts {
  sendAheadQuantity: string;
  rows: ReadonlyMap<string, { quantity: string; piecesPerCycle: string; cyclesPerPiece: string }>;
}

const scale = 1_000_000n;
function units(quantity: string | number) {
  const [whole = '0', fraction = ''] = (
    typeof quantity === 'number' ? quantity.toFixed(6) : quantity
  ).split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0'));
}

/**
 * Save needs to know whether a proposed start meets the release. For send-ahead,
 * count how many pieces each row has released by that instant. Completion times
 * never decrease, so a binary search avoids allocating one entry per piece.
 */
export function releaseBy(
  order: PlanOrder,
  operationId: string,
  startMs: number,
  context: PlanContext,
  exact?: ReleaseCounts,
): boolean {
  const pair = predecessorOf(order, operationId);
  if (!pair) return true;
  const { operation, predecessor } = pair;
  if (predecessor.sendAheadQuantity <= 0) {
    const release = releaseOf(order, operationId, context);
    return release !== undefined && release.atMs <= startMs;
  }
  const rows = rowsOfOperation(order, predecessor);
  // Whole pieces finish independently on each machine. Only fractional stock
  // quantities need a search in millionths. Keep Postgres decimals as text.
  const target = units(exact?.sendAheadQuantity ?? predecessor.sendAheadQuantity);
  const quantityOf = (row: (typeof rows)[number]) =>
    units(exact?.rows.get(row.id)?.quantity ?? row.quantity);
  const step =
    target % scale === 0n && rows.every((row) => quantityOf(row) % scale === 0n) ? scale : 1n;
  let remaining = target / step;
  const later = availabilityOn(context, rowsOfOperation(order, operation)[0]?.equipment);
  for (const row of rows) {
    if (!row.placement) return false;
    const windows = availabilityOn(context, row.equipment);
    let low = 0n;
    const available = quantityOf(row) / step;
    const counts = exact?.rows.get(row.id);
    const rates = counts
      ? {
          ...row.rates,
          piecesPerCycle: counts.piecesPerCycle,
          cyclesPerPiece: counts.cyclesPerPiece,
        }
      : row.rates;
    let high = available < remaining ? available : remaining;
    while (low < high) {
      const count = (low + high + 1n) / 2n;
      const quantity =
        step === scale
          ? String(count)
          : `${count / scale}.${String(count % scale).padStart(6, '0')}`;
      const piece = addWork(windows, row.placement.runStartMs, runSecondsFor(quantity, rates));
      const release = piece && leadForward(operation.leadTimeS, piece.endMs, later, context);
      if (release !== null && release <= startMs) low = count;
      else high = count - 1n;
    }
    remaining -= low;
  }
  return remaining <= 0;
}
