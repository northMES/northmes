// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { g1PlanContext, lastPieceMinEnd, placeUnderRelease, releaseOf } from '../src/index.ts';

const context = g1PlanContext();
const order = (number: string) => {
  const found = context.orders.find((each) => each.number === number);
  if (found === undefined) throw new Error(`no order ${number}`);
  return found;
};

describe('releaseOf (plan 07, Rules between operations)', () => {
  it('GT4 finds a split release across a break in row tie order without pricing each piece', () => {
    const base = order('1004');
    const first = base.jobOrders.find((row) => row.operationId === '1004.10');
    if (!first) throw new Error('Missing 1004.10');
    let reads = 0;
    const rates = {
      ...first.rates,
      cycleSeconds: 30,
      planningFactor: 1,
      piecesPerCycle: 4,
      get cyclesPerPiece() {
        reads += 1;
        return 1;
      },
    };
    const row = { ...first, rates, quantity: 2048 };
    const split = {
      ...base,
      operations: base.operations.map((op) =>
        op.id === '1004.10' ? { ...op, sendAheadQuantity: 2048 } : op,
      ),
      jobOrders: [
        { ...row, id: 'second', displayNumber: '1004.10b' },
        row,
        ...base.jobOrders.filter((job) => job !== first),
      ],
    };
    // Both rows finish cycle 256 at 07:53 UTC, after the 07:30 to 07:45 break.
    expect(releaseOf(split, '1004.20', context)).toEqual({
      fromRow: '1004.10b',
      fromJobOrderId: 'second',
      pointMs: Date.UTC(2026, 10, 5, 7, 53),
      atMs: Date.UTC(2026, 10, 5, 8, 23),
    });
    expect(reads).toBeLessThan(1024);
  });

  it('GT1 the release of 1001.20 is the end of 1001.10 plus its 1 h lead time', () => {
    expect(releaseOf(order('1001'), '1001.20', context)).toEqual({
      fromRow: '1001.10',
      fromJobOrderId: 'jo-1001-10',
      pointMs: Date.UTC(2026, 10, 4, 7),
      atMs: Date.UTC(2026, 10, 4, 8),
    });
  });

  it('GT4 counts a short split once and requires the other run to fit the horizon', () => {
    const base = order('1004');
    const row = base.jobOrders.find((job) => job.operationId === '1004.10');
    if (!row?.equipment) throw new Error('Missing 1004.10 machine');
    const split = {
      ...base,
      jobOrders: [
        ...base.jobOrders,
        { ...row, id: 'short', displayNumber: '1004.10b', quantity: 60 },
      ],
    };
    // At 07:30 the longer run has made 240 pieces and the shorter one has made 60.
    expect(releaseOf(split, '1004.20', context)?.pointMs).toBe(Date.UTC(2026, 10, 5, 7, 30));
    const availability = {
      ...context.availability,
      [row.equipment]: [{ fromMs: Date.UTC(2026, 10, 5, 5), toMs: Date.UTC(2026, 10, 5, 7, 30) }],
    };
    expect(releaseOf(split, '1004.20', { ...context, availability })).toBeUndefined();
  });

  it('GT4 the release of 300 pieces of 1004.10 is Thu 09:15, the setup end plus 9 000 s of run across the break, plus the lead time Thu 09:45', () => {
    expect(releaseOf(order('1004'), '1004.20', context)).toEqual({
      fromRow: '1004.10',
      fromJobOrderId: 'jo-1004-10',
      pointMs: Date.UTC(2026, 10, 5, 8, 15),
      atMs: Date.UTC(2026, 10, 5, 8, 45),
    });
  });

  it('GT4 the last-piece bound of 1004.20 is 1004.10 end plus lead plus one cycle, Fri 08:45:20', () => {
    const row = order('1004').jobOrders.find((each) => each.displayNumber === '1004.20');

    expect(row && lastPieceMinEnd(order('1004'), row, context)).toBe(
      Date.UTC(2026, 10, 6, 7, 45, 20),
    );
  });

  it('GT4 keeps the send-ahead release but refuses placement when the final cycle cannot fit', () => {
    const base = order('1004');
    const row = base.jobOrders.find((each) => each.displayNumber === '1004.20');
    if (!row?.equipment) throw new Error('Missing 1004.20 machine');
    const limited = {
      ...context,
      orders: [base],
      availability: {
        ...context.availability,
        [row.equipment]: [
          { fromMs: Date.UTC(2026, 10, 5), toMs: Date.UTC(2026, 10, 6, 7, 45, 19) },
        ],
      },
    };
    const release = releaseOf(base, row.operationId, limited);
    if (!release) throw new Error('Missing send-ahead release');
    expect(release.atMs).toBe(Date.UTC(2026, 10, 5, 8, 45));
    expect(lastPieceMinEnd(base, row, limited)).toBeUndefined();
    expect(placeUnderRelease(base, row, release, limited)).toBeNull();
  });

  it('a first operation has no release', () => {
    expect(releaseOf(order('1001'), '1001.10', context)).toBeUndefined();
  });
});
