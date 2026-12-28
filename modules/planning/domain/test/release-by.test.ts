// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { g1PlanContext, releaseBy, releaseOf } from '../src/index.ts';

describe('E07-S05 release by a proposed start', () => {
  it('agrees with releaseOf across a break and counts a large split without enumerating pieces', () => {
    const context = g1PlanContext();
    const order = context.orders.find((row) => row.number === '1004');
    const first = order?.jobOrders.find((row) => row.operationId === '1004.10');
    if (!order || !first) throw new Error('Missing fixture order');
    const start = releaseOf(order, '1004.20', context)?.atMs;
    if (!start) throw new Error('Missing release');
    const job = {
      ...first,
      quantity: 300_000_000,
      rates: { ...first.rates, piecesPerCycle: first.rates.piecesPerCycle * 1_000_000 },
    };
    const large = {
      ...order,
      operations: order.operations.map((op) =>
        op.id === '1004.10' ? { ...op, sendAheadQuantity: 600_000_000 } : op,
      ),
      jobOrders: [
        job,
        { ...job, id: 'split' },
        ...order.jobOrders.filter((row) => row.id !== first.id),
      ],
    };
    expect(releaseBy(large, '1004.20', start - 1, context)).toBe(false);
    expect(releaseBy(large, '1004.20', start, context)).toBe(true);
  });
});
