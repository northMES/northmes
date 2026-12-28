// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { g1PlanContext, releaseBy, releaseOf } from '../src/index.ts';

describe('E07-S05 release by a proposed start', () => {
  it('does not pool unfinished pieces across two split rows', () => {
    const context = g1PlanContext();
    const order = context.orders.find((row) => row.number === '1004');
    const first = order?.jobOrders.find((row) => row.operationId === '1004.10');
    if (!order || !first?.placement) throw new Error('Missing fixture order');
    const job = {
      ...first,
      quantity: 1,
      rates: {
        cycleSeconds: 10,
        piecesPerCycle: 1,
        cyclesPerPiece: 2,
        planningFactor: 1,
        retoolSeconds: 0,
        fixedSeconds: 0,
      },
    };
    const split = {
      ...order,
      operations: order.operations.map((op) => ({ ...op, leadTimeS: 0, sendAheadQuantity: 1 })),
      jobOrders: [
        job,
        { ...job, id: 'split' },
        ...order.jobOrders.filter((row) => row.operationId !== '1004.10'),
      ],
    };
    const start = first.placement.runStartMs;
    expect(releaseBy(split, '1004.20', start + 10000, context)).toBe(false);
    expect(releaseBy(split, '1004.20', start + 20000, context)).toBe(true);
  });
  it.each([0.5, 2.5, 0.000001])('counts a fractional final quantity of %s', (quantity) => {
    const context = g1PlanContext();
    const order = context.orders.find((row) => row.number === '1004');
    const first = order?.jobOrders.find((row) => row.operationId === '1004.10');
    if (!order || !first?.placement) throw new Error('Missing fixture order');
    const fractional = {
      ...order,
      operations: order.operations.map((op) => ({
        ...op,
        leadTimeS: 0,
        sendAheadQuantity: quantity,
      })),
      jobOrders: order.jobOrders.map((row) => (row === first ? { ...row, quantity } : row)),
    };
    expect(releaseBy(fractional, '1004.20', first.placement.runStartMs, context)).toBe(false);
    expect(releaseBy(fractional, '1004.20', first.placement.endMs, context)).toBe(true);
  });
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
