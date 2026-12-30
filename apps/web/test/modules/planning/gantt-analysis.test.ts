// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { g1Expected } from '@northmes/planning-domain';
import { describe, expect, it } from 'vitest';
import { analyzeGantt, planContextOf } from '../../../src/modules/planning/gantt-analysis.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { chainOf as chainView } from '../../../src/modules/planning/screens/gantt/gantt-chain.ts';

/**
 * g1.expected.json is the oracle of phase 2 (plan 18): the values the calculator script produced
 * for G1, which the domain functions now compute. The snapshot's analysis, built from floatOf,
 * criticalChain, releaseOf and workload, deep-equals them, mapped to the snapshot's shape. The
 * fixture's prose details are not compared.
 */
const ms = (instant: string) => Date.parse(instant);

it('CAL11 shares each of three calendars across 40 machines for one plan horizon', () => {
  const versions = (start: string) => [
    {
      effectiveFrom: '2027-01-01',
      cycleAnchor: '2027-01-04',
      weeks: [[{ isoWeekday: 1, start, end: '16:00', breaks: [] }]],
    },
  ];
  const early = versions('06:00');
  const late = versions('08:00');
  const equipment = Array.from({ length: 40 }, (_, i) => ({
    code: `M${i}`,
    name: `M${i}`,
    group: 'M',
    isPlannable: true,
    calendar: `C${i % 3}`,
  }));
  const machineVersions = new Map(
    equipment.flatMap(({ code }, i) =>
      i % 3 ? [[code, i % 3 === 1 ? early : late] as const] : [],
    ),
  );
  const nowMs = ms('2027-03-01T00:00Z');
  const base = {
    ...g1Snapshot(),
    nowMs,
    fenceMs: nowMs,
    productionOrders: [],
    equipment,
    calendar: { name: 'C0', versions: versions('07:00'), machineVersions },
  };
  const { availability } = planContextOf(base, { fromMs: nowMs, toMs: nowMs + 56 * 86400000 });
  expect(new Set(Object.values(availability)).size).toBe(3);
  expect(availability.M0?.[0]?.fromMs).toBe(ms('2027-03-01T06:00Z'));
  expect(availability.M1?.[0]?.fromMs).toBe(ms('2027-03-01T05:00Z'));
  expect(availability.M2?.[0]?.fromMs).toBe(ms('2027-03-01T07:00Z'));
  expect(availability.M39).toHaveLength(12);
  const shorter = planContextOf(base, { fromMs: nowMs, toMs: nowMs });
  expect(shorter.availability.M39).toHaveLength(4);
});

it('includes the Stockholm spring production day only when its clamped start is in range', () => {
  const snapshot = g1Snapshot();
  const base = {
    ...snapshot,
    plant: { ...snapshot.plant, productionDayStart: '02:30' },
    productionOrders: [],
  };
  const toMs = ms('2027-03-28T03:00Z');
  const atStart = analyzeGantt(base, { fromMs: ms('2027-03-28T01:00Z'), toMs });
  expect(atStart.workload[0]).toMatchObject({ label: '2027-03-28' });
  const afterStart = analyzeGantt(base, { fromMs: ms('2027-03-28T01:15Z'), toMs });
  expect(afterStart.workload).toEqual([]);
});

it('GT1 bounds calendar expansion for distant deadlines and keeps elapsed slack without partial float', () => {
  const snapshot = g1Snapshot();
  const deadlineMs = Date.UTC(2029, 0, 1);
  const productionOrders = snapshot.productionOrders.map((order) =>
    order.number === '1001' ? { ...order, deadlineMs } : order,
  );
  const base = { ...snapshot, productionOrders };
  const range = { fromMs: snapshot.nowMs, toMs: snapshot.nowMs + 86_400_000 };
  const windows = planContextOf(base, range).availability.CNC1;
  expect(windows?.at(-1)?.toMs).toBeLessThan(Date.UTC(2028, 0, 1));
  const analysis = analyzeGantt(base, range);
  const end = Date.UTC(2026, 10, 5, 9, 45);
  expect(analysis.orders['po-1001']?.slackElapsedS).toBe((deadlineMs - end) / 1000);
  expect(analysis.jobOrders['jo-1001-10']?.float).toBeUndefined();
});

it('GT4 omits send-ahead and calendar claims that need an old predecessor outside the horizon', () => {
  const snapshot = g1Snapshot();
  const productionOrders = snapshot.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((row) =>
      row.id === 'jo-1004-10'
        ? {
            ...row,
            placement: {
              setupStartMs: Date.UTC(2024, 10, 7, 5),
              runStartMs: Date.UTC(2024, 10, 7, 5, 30),
              endMs: Date.UTC(2024, 10, 8, 7, 15),
              segments: [],
            },
          }
        : row,
    ),
  }));
  const { jobOrders } = analyzeGantt(
    { ...snapshot, productionOrders },
    { fromMs: Date.UTC(2026, 10, 2), toMs: Date.UTC(2026, 10, 9) },
  );
  const successor = jobOrders['jo-1004-20'];
  const kinds = successor?.constraints.map((line) => line.kind);
  expect(kinds).toContain('deadline');
  expect(kinds).toContain('calendar');
  expect(successor?.release).toBeUndefined();
  expect(kinds).not.toContain('release');
  expect(kinds).not.toContain('lastPiece');
  const predecessor = jobOrders['jo-1004-10']?.constraints.map((line) => line.kind);
  expect(predecessor).toContain('oneJobAtATime');
  expect(predecessor).not.toContain('calendar');
});

const januaryWeek = { fromMs: Date.UTC(2029, 0, 1), toMs: Date.UTC(2029, 0, 8) };

function continuousPlan(setupStartMs: number, endMs: number) {
  const snapshot = g1Snapshot();
  const order = snapshot.productionOrders.find((each) => each.number === '1006');
  if (!order) throw new Error('Missing order 1006');
  const nowMs = Date.UTC(2026, 0, 1);
  const week = Array.from({ length: 7 }, (_, index) => ({
    isoWeekday: index + 1,
    start: '00:00',
    end: '00:00',
    breaks: [],
  }));
  return {
    ...snapshot,
    nowMs,
    fenceMs: nowMs,
    plant: { ...snapshot.plant, timeZone: 'UTC', productionDayStart: '00:00' },
    calendar: {
      name: 'Continuous',
      versions: [{ effectiveFrom: '2025-01-01', cycleAnchor: '2025-01-06', weeks: [week] }],
    },
    productionOrders: [
      {
        ...order,
        deadlineMs: Date.UTC(2029, 0, 3),
        jobOrders: order.jobOrders.map((row) => ({
          ...row,
          plannedSetupS: 0,
          plannedRunS: (endMs - setupStartMs) / 1000,
          placement: { setupStartMs, runStartMs: setupStartMs, endMs, segments: [] },
        })),
      },
    ],
  };
}

it('GT5 counts the last day of a long run without charging unloaded years as closed time', () => {
  const base = continuousPlan(Date.UTC(2026, 0, 1), Date.UTC(2029, 0, 2));
  const { workload } = analyzeGantt(base, januaryWeek);
  expect(workload.find((cell) => cell.equipment === 'MILL1')).toMatchObject({
    label: '2029-01-01',
    runS: 86_400,
    overloadS: 0,
  });
});

it.each([
  { plannedRunS: 169_200, runS: 86_400 },
  { plannedRunS: 86_400, runS: 3600 },
  { plannedRunS: 82_800, runS: 0 },
])('GT5 deducts earlier work from a $plannedRunS s run', ({ plannedRunS, runS }) => {
  const base = continuousPlan(Date.UTC(2026, 0, 1), Date.UTC(2029, 0, 2));
  const calendar = {
    ...base.calendar,
    deviations: [
      {
        kind: 'nonWorking' as const,
        startsLocal: '2026-01-02T00:00',
        endsLocal: '2029-01-01T00:00',
      },
    ],
  };
  const productionOrders = base.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((row) => ({
      ...row,
      plannedSetupS: 3600,
      plannedRunS,
      placement: { ...row.placement, runStartMs: Date.UTC(2026, 0, 1, 1) },
    })),
  }));
  const { workload } = analyzeGantt({ ...base, calendar, productionOrders }, januaryWeek);
  expect(workload.find((cell) => cell.equipment === 'MILL1')).toMatchObject({
    label: '2029-01-01',
    setupS: 0,
    runS,
    overloadS: 0,
  });
});

it('GT5 marks only the overlapping day unavailable when the history limit cuts a run short', () => {
  const base = continuousPlan(Date.UTC(2026, 0, 1), Date.UTC(2046, 0, 2));
  const productionOrders = base.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((row) => ({ ...row, plannedRunS: 409_968_000 })),
  }));
  const { workload } = analyzeGantt(
    { ...base, productionOrders },
    { fromMs: Date.UTC(2046, 0, 1), toMs: Date.UTC(2046, 0, 3) },
  );
  const days = workload.filter((cell) => cell.equipment === 'MILL1');
  expect(days[0]).toMatchObject({ label: '2046-01-01', historyUnavailable: true });
  expect(days[1]).toMatchObject({ label: '2046-01-02', freeS: 86_400 });
  expect(days[1]).not.toHaveProperty('historyUnavailable');
});

it('GT5 counts work after a long shutdown even when the job predates the history limit', () => {
  const base = continuousPlan(Date.UTC(2026, 0, 1), Date.UTC(2049, 0, 2));
  const calendar = {
    ...base.calendar,
    deviations: [
      {
        kind: 'nonWorking' as const,
        startsLocal: '2026-01-02T00:00',
        endsLocal: '2046-01-01T00:00',
      },
      {
        kind: 'nonWorking' as const,
        startsLocal: '2046-01-02T00:00',
        endsLocal: '2049-01-01T00:00',
      },
    ],
  };
  const productionOrders = base.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((row) => ({ ...row, plannedRunS: 172_800 })),
  }));
  const { workload } = analyzeGantt(
    { ...base, calendar, productionOrders },
    { fromMs: Date.UTC(2049, 0, 1), toMs: Date.UTC(2049, 0, 2) },
  );
  expect(workload.find((cell) => cell.equipment === 'MILL1')).toMatchObject({
    runS: 0,
    freeS: 86_400,
  });
});

it('GT1 keeps elapsed slack but omits working float when the fence predates coverage', () => {
  const base = continuousPlan(Date.UTC(2029, 0, 2), Date.UTC(2029, 0, 2, 1));
  const { orders, jobOrders } = analyzeGantt(base, januaryWeek);
  expect(orders['po-1006']?.slackElapsedS).toBe(82_800);
  expect(jobOrders['jo-1006-10']?.float).toBeUndefined();
  const covered = analyzeGantt({ ...base, fenceMs: januaryWeek.fromMs }, januaryWeek);
  expect(covered.jobOrders['jo-1006-10']?.float).toMatchObject({
    earliestStartMs: januaryWeek.fromMs,
    waitWorkingS: 86_400,
  });
});

it('ADR0089 keeps the viewed week without expanding back to old placements', () => {
  const range = { fromMs: Date.UTC(2029, 0, 1), toMs: Date.UTC(2029, 0, 8) };
  const windows = planContextOf(g1Snapshot(), range).availability.CNC1;
  expect(windows?.[0]?.fromMs).toBeGreaterThan(Date.UTC(2027, 0, 1));
  expect(windows?.some(({ fromMs }) => fromMs >= range.fromMs && fromMs < range.toMs)).toBe(true);
});

it('GT2 leaves the root unknown when an undated order blocks 1003 on CNC1', () => {
  const snapshot = g1Snapshot();
  const productionOrders = snapshot.productionOrders.map((order) => {
    if (order.number !== '1001') return order;
    const { deadlineMs, deadlineDate, ...undated } = order;
    return undated;
  });
  const base = { ...snapshot, productionOrders };
  const analysis = analyzeGantt(base, { fromMs: snapshot.nowMs, toMs: snapshot.nowMs + 86400000 });
  const view = chainView({ ...base, analysis }, 'po-1003');
  expect(analysis.orders['po-1003']?.chain?.continues).toBe(true);
  expect(view?.announcement).toContain('chain incomplete');
  expect(view?.title).toContain('chain incomplete');
  expect(view?.sentences.at(-1)?.text).toContain('1001.10');
});

it('keeps placements but removes lateness, slack and deadline constraints without a deadline', () => {
  const snapshot = g1Snapshot();
  const productionOrders = snapshot.productionOrders.map((order) => {
    if (order.number !== '1003') return order;
    const { deadlineMs, deadlineDate, ...undated } = order;
    return undated;
  });
  const result = analyzeGantt(
    { ...snapshot, productionOrders },
    { fromMs: snapshot.nowMs, toMs: snapshot.nowMs + 86400000 },
  );
  const order = productionOrders.find((each) => each.number === '1003');
  if (!order) throw new Error('Missing order 1003');
  const analysis = result.orders[order.id];
  expect(analysis?.plannedEndMs).toBeTypeOf('number');
  expect(analysis?.late).toBe(false);
  expect(analysis?.slackElapsedS).toBeUndefined();
  for (const row of order.jobOrders) {
    const job = result.jobOrders[row.id];
    expect(job?.constraints.some((line) => line.kind === 'deadline')).toBe(false);
    expect(job?.float).toBeUndefined();
  }
});

describe('the G1 analysis against g1.expected.json (plan 18, phase 2)', () => {
  const { analysis, productionOrders } = g1Snapshot();
  const jobOrderId = (displayNumber: string) =>
    productionOrders
      .flatMap((order) => order.jobOrders)
      .find((row) => row.displayNumber === displayNumber)?.id ?? '';

  it('GT1 GT2 the floats of the four rows equal the expected values', () => {
    const floats = Object.fromEntries(
      Object.keys(g1Expected.GT1_GT2_floats).map((displayNumber) => [
        displayNumber,
        analysis.jobOrders[jobOrderId(displayNumber)]?.float,
      ]),
    );
    const expected = Object.fromEntries(
      Object.entries(g1Expected.GT1_GT2_floats).map(([displayNumber, values]) => {
        const { detail: _detail, ...named } = values.bindingConstraint;
        // The fixture names the binding row by display number; the domain adds its job order id.
        const binding =
          named.boundBy === undefined
            ? named
            : { ...named, boundByJobOrderId: jobOrderId(named.boundBy) };
        return [
          displayNumber,
          {
            earliestStartMs: ms(values.earliestStart.instant),
            waitWorkingS: values.waitWorkingS,
            latestStartMs: ms(values.latestStart.instant),
            latestEndMs: ms(values.latestEnd.instant),
            totalFloatWorkingS: values.totalFloatWorkingS,
            freeFloatWorkingS: values.freeFloatWorkingS,
            binding,
            critical: values.critical,
          },
        ];
      }),
    );

    expect(floats).toEqual(expected);
  });

  it('GT1 GT2 the slack, late-by and chains of 1001 and 1003 equal the expected values', () => {
    const chainOf = (orderId: string) =>
      analysis.orders[orderId]?.chain?.rows.map((row) => ({
        row: row.row,
        bindingConstraint: row.bindingText,
        ...(row.critical && { critical: true }),
        ...(row.root && { root: true }),
        ...(row.otherOrder !== undefined && {
          otherOrder: row.otherOrder,
          totalFloatWorkingS: row.totalFloatWorkingS,
        }),
      }));

    expect(analysis.orders['po-1001']).toMatchObject({
      late: false,
      slackElapsedS: g1Expected.GT1_float_1001.slackToDeadlineElapsedS,
      plannedEndMs: ms(g1Expected.GT1_float_1001.plannedEnd.instant),
    });
    expect(chainOf('po-1001')).toEqual(g1Expected.GT1_chain_1001.chain);
    expect(analysis.orders['po-1001']?.chain?.criticalRows).toEqual(
      g1Expected.GT1_chain_1001.criticalRows,
    );
    expect(analysis.orders['po-1003']).toMatchObject({
      late: true,
      slackElapsedS: -g1Expected.GT2_late_chain_1003.lateByElapsedS,
      lateByWorking: {
        seconds: g1Expected.GT2_late_chain_1003.lateByWorkingSOnMILL1,
        equipment: 'MILL1',
      },
      plannedEndMs: ms(g1Expected.GT2_late_chain_1003.plannedEnd.instant),
    });
    expect(chainOf('po-1003')).toEqual(g1Expected.GT2_chain_1003.chain);
    expect(analysis.orders['po-1003']?.chain?.criticalRows).toEqual(
      g1Expected.GT2_chain_1003.criticalRows,
    );
  });

  it('GT4 the release of 1004.20 equals the expected send-ahead instants', () => {
    expect(analysis.jobOrders['jo-1004-20']?.release).toMatchObject({
      fromRow: '1004.10',
      pointMs: ms(g1Expected.GT4_send_ahead_last_piece_1004.releaseOf300Pieces.instant),
      atMs: ms(g1Expected.GT4_send_ahead_last_piece_1004.releaseWithLead1800.instant),
    });
    expect(
      analysis.jobOrders['jo-1004-20']?.constraints.find((line) => line.kind === 'lastPiece')?.text,
    ).toContain('Fri 6 Nov 08:45');
  });

  it('GT5 the workload of the five production days equals the expected table', () => {
    const days = new Set(g1Expected.GT5_workload_week45.map((bucket) => bucket.productionDay));
    const buckets = analysis.workload
      .filter((bucket) => days.has(bucket.label))
      .map(
        ({
          label,
          equipment,
          availableS,
          loadedS,
          setupS,
          runS,
          utilizationPermille,
          overloadS,
          items,
        }) => ({
          productionDay: label,
          equipment,
          availableS,
          loadedS,
          setupS,
          runS,
          utilizationPermille,
          overloadS,
          items,
        }),
      );

    expect(buckets).toEqual(g1Expected.GT5_workload_week45);
  });

  it('GT7 the start, end and segments of every placement equal the expected placements', () => {
    for (const order of productionOrders) {
      for (const row of order.jobOrders) {
        const expected = g1Expected.placements[row.displayNumber];
        // The oracle has no run start; gantt-data.test.ts pins it for 1001.10.
        const { runStartMs: _, ...placement } = row.placement ?? {};
        expect(placement, row.displayNumber).toEqual({
          setupStartMs: ms(expected?.start.instant ?? ''),
          endMs: ms(expected?.end.instant ?? ''),
          segments: expected?.segments.map(({ from, to }) => ({ fromMs: ms(from), toMs: ms(to) })),
        });
      }
    }
  });
});
