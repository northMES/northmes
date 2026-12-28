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
): boolean {
  const pair = predecessorOf(order, operationId);
  if (!pair) return true;
  const { operation, predecessor } = pair;
  let remaining = predecessor.sendAheadQuantity;
  if (remaining <= 0) {
    const release = releaseOf(order, operationId, context);
    return release !== undefined && release.atMs <= startMs;
  }
  const rows = rowsOfOperation(order, predecessor);
  const later = availabilityOn(context, rowsOfOperation(order, operation)[0]?.equipment);
  for (const row of rows) {
    if (!row.placement) return false;
    const windows = availabilityOn(context, row.equipment);
    let low = 0;
    let high = Math.min(Math.floor(row.quantity), Math.ceil(remaining));
    while (low < high) {
      const count = Math.ceil((low + high) / 2);
      const piece = addWork(windows, row.placement.runStartMs, runSecondsFor(count, row.rates));
      const release = piece && leadForward(operation.leadTimeS, piece.endMs, later, context);
      if (release !== null && release <= startMs) low = count;
      else high = count - 1;
    }
    remaining -= low;
  }
  return remaining <= 0;
}
