// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import { describe, expect, it } from 'vitest';
import { noEnteredOrders } from '../../../src/modules/planning/entered-orders.ts';
import { g1DataSource, ganttPageSize } from '../../../src/modules/planning/gantt-data.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { applyDraft } from '../../../src/modules/planning/gantt-draft.ts';
import { loadedSnapshot } from '../../../src/modules/planning/gantt-loaded.ts';
import { boardHoverFields } from '../../../src/modules/planning/screens/board/board-hover-card.tsx';
import { boardModelOf } from '../../../src/modules/planning/screens/board/board-rows.ts';
import {
  buildGanttRows,
  jobOrderRowsOf,
  notPlacedRows,
  summaryName,
  summarySpan,
} from '../../../src/modules/planning/screens/gantt/gantt-rows.ts';
import { releasedRouting } from './released-routing.ts';

const w45 = { fromMs: Date.UTC(2026, 10, 1, 23), toMs: Date.UTC(2026, 10, 8, 23) };
const iso = (ms: number) => new Date(ms).toISOString();

/** The row list of G1 with one order entered by hand, which has no machine yet. */
async function rowsWithEntered() {
  return g1DataSource.loadRows(
    {},
    { first: ganttPageSize },
    {
      entered: {
        ...noEnteredOrders,
        productionOrders: [
          {
            plant: 'pyr',
            number: 'N-1007',
            article: 'Gear blank 32',
            releasedRouting: releasedRouting('Gear blank 32'),
            quantity: 10,
            deadlineDate: '2026-11-20',
            priority: null,
            color: 'palette-1',
            suppliedLines: [],
            createdAtMs: Date.UTC(2026, 10, 1),
            createdBy: 'planner',
          },
        ],
      },
    },
  );
}

describe('ADR0089 the plan of the loaded rows and chunks', () => {
  it('E07-S01 lists unplaced siblings by split number through .10 even when IDs sort backwards', () => {
    const snapshot = g1Snapshot();
    const order = snapshot.productionOrders.find((row) => row.number === '1003');
    const source = order?.jobOrders.find((row) => row.displayNumber === '1003.10');
    if (!order || !source) throw new Error('Missing source job');
    const { placement, equipment, ...unplaced } = source;
    const jobOrders = Array.from({ length: 10 }, (_, index) => ({
      ...unplaced,
      id: `job-${index}`,
      displayNumber: index === 9 ? '1003.10' : `1003.10.${10 - index}`,
    }));
    const rows = buildGanttRows({ ...snapshot, productionOrders: [{ ...order, jobOrders }] });
    expect(notPlacedRows(rows).map((row) => row.jobOrder.displayNumber)).toEqual([
      '1003.10',
      '1003.10.2',
      '1003.10.3',
      '1003.10.4',
      '1003.10.5',
      '1003.10.6',
      '1003.10.7',
      '1003.10.8',
      '1003.10.9',
      '1003.10.10',
    ]);
  });

  it('only uses machine times and allows moves when the row and placement versions agree', async () => {
    const rows = await rowsWithEntered();
    const chunk = await g1DataSource.loadChunk(iso(w45.fromMs), iso(w45.toMs), {});
    const job = chunk.jobOrders[0];
    if (!job) throw new Error('Missing placement');
    const machineTimes = new Map([['CNC1', job]]);
    const orders = rows.orders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((row) =>
        row.id === job.id ? { ...row, version: 2, machineTimes } : row,
      ),
    }));
    for (const version of [1, 2, 3]) {
      const plan = loadedSnapshot(rows.frame, orders, [{ ...job, version }], w45);
      const loaded = plan.productionOrders
        .flatMap((order) => order.jobOrders)
        .find((row) => row.id === job.id);
      expect(loaded?.placement).toEqual(job.placement);
      expect(loaded?.machineTimes).toBe(version === 2 ? machineTimes : undefined);
      expect(plan.versionsMatch).toBe(version === 2);
    }
  });

  it('uses the entire saved order span for lateness when its final job is outside loaded chunks', async () => {
    const rows = await rowsWithEntered();
    const chunk = await g1DataSource.loadChunk(iso(w45.fromMs), iso(w45.toMs), {});
    const jobs = chunk.jobOrders.filter((job) => job.displayNumber !== '1003.20');
    const snapshot = loadedSnapshot(rows.frame, rows.orders, jobs, w45);
    expect(snapshot.analysis.orders['po-1003']).toMatchObject({
      plannedEndMs: Date.UTC(2026, 10, 5, 5, 15),
      slackElapsedS: -54900,
      late: true,
    });
    const first = jobs.find((job) => job.displayNumber === '1003.10');
    if (!first?.placement || !first.equipment) throw new Error('Missing first placement');
    expect(snapshot.analysis.jobOrders[first.id]?.constraints).toContainEqual(
      expect.objectContaining({ kind: 'deadline', holds: false }),
    );
    const draft = applyDraft(
      snapshot,
      {
        runs: [],
        changes: [
          {
            jobOrderId: first.id,
            orderId: first.orderId,
            displayNumber: first.displayNumber,
            equipment: first.equipment,
            reason: 'moved',
            to: { ...first.placement, endMs: first.placement.endMs + 60000 },
          },
        ],
      },
      w45,
    );
    expect(draft.analysis.orders['po-1003']?.slackElapsedS).toBeUndefined();
    expect(draft.analysis.jobOrders[first.id]?.constraints.some((c) => c.kind === 'deadline')).toBe(
      false,
    );
  });
  it('shows unknown lateness for a dated order with an unplaced job, even with a partial span', async () => {
    const rows = await rowsWithEntered();
    const chunk = await g1DataSource.loadChunk(iso(w45.fromMs), iso(w45.toMs), {});
    const jobs = chunk.jobOrders.filter((job) => job.displayNumber !== '1003.20');
    const orders = rows.orders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((job) => {
        if (job.displayNumber !== '1003.20') return job;
        const { equipment, ...unplaced } = job;
        return unplaced;
      }),
    }));
    const snapshot = loadedSnapshot(rows.frame, orders, jobs, w45);
    const row = buildGanttRows(snapshot).find(
      (row) => row.kind === 'order' && row.order.number === '1003',
    );
    if (row?.kind !== 'order' || !row.subRows[0]) throw new Error('Missing order 1003');
    expect(row.analysis?.slackElapsedS).toBeUndefined();
    expect(summaryName(row, snapshot.plant.timeZone, DEFAULT_PRESENTATION)).toContain(
      'planned end unknown',
    );
    expect(
      boardHoverFields(row.subRows[0], snapshot, 'CNC 1', DEFAULT_PRESENTATION).find(
        (field) => field.id === 'lateBy',
      )?.value,
    ).toBe('Unknown');
  });
  it('#1402 distinguishes reservations in the repeated Stockholm hour in order names', async () => {
    const rows = await rowsWithEntered();
    const snapshot = loadedSnapshot(rows.frame, rows.orders, [], w45);
    const row = buildGanttRows(snapshot).find(
      (row) => row.kind === 'order' && row.order.number === '1003',
    );
    if (row?.kind !== 'order') throw new Error('Missing order 1003');
    const formats = { ...DEFAULT_PRESENTATION, dateFormat: 'dmySlash', hourCycle: 'h12' } as const;
    for (const [takenAt, label] of [
      ['2026-10-25T00:30:00Z', 'CEST'],
      ['2026-10-25T01:30:00Z', 'CET'],
    ] as const) {
      const jobOrders = row.order.jobOrders.map((job) => ({
        ...job,
        takenAt,
        holderName: 'Planner A',
      }));
      expect(
        summaryName({ ...row, order: { ...row.order, jobOrders } }, 'Europe/Stockholm', formats),
      ).toContain(`Soft lock: Planner A since 25/10/2026 2:30 am ${label}`);
    }
  });
  it('keeps saved blocks on unavailable plant machines and hides their empty rows', async () => {
    const rows = await rowsWithEntered();
    const chunk = await g1DataSource.loadChunk(iso(w45.fromMs), iso(w45.toMs), {});
    const snapshot = loadedSnapshot(rows.frame, rows.orders, chunk.jobOrders, w45);
    const equipment = snapshot.equipment.map((machine) => ({
      ...machine,
      isPlannable: false,
      unavailableReason: 'archived' as const,
    }));
    const model = boardModelOf({ ...snapshot, equipment }, w45);
    const machines = model.groups.flatMap((group) => group.machines);
    expect(machines.length).toBeGreaterThan(0);
    expect(machines.every((machine) => machine.blocks.length > 0)).toBe(true);
    expect(
      machines.flatMap((machine) => machine.blocks.map((row) => row.jobOrder.id)).sort(),
    ).toEqual(chunk.jobOrders.map((job) => job.id).sort());
  });
  it('ADR0089 takes each placement from the loaded chunks and marks a placed job order whose chunk is not loaded as awaiting it', async () => {
    const rows = await rowsWithEntered();
    const w45Chunk = await g1DataSource.loadChunk(iso(w45.fromMs), iso(w45.toMs), {});

    const snapshot = loadedSnapshot(rows.frame, rows.orders, w45Chunk.jobOrders, w45);
    const jobOrders = snapshot.productionOrders.flatMap((order) => order.jobOrders);

    expect(jobOrders.find((row) => row.id === 'jo-1001-10')?.placement?.setupStartMs).toBe(
      Date.UTC(2026, 10, 3, 10, 30),
    );
    // 1005 lies in week 46, whose chunk is not loaded.
    const waiting = jobOrders.find((row) => row.displayNumber === '1005.10');
    expect(waiting?.placement).toBeUndefined();
    expect(waiting?.awaitingPlacement).toBe(true);
    // An order entered by hand has no machine, so it is not placed and awaits nothing.
    const entered = jobOrders.filter((row) => row.orderId === 'po-N-1007');
    expect(entered.length).toBeGreaterThan(0);
    expect(entered.every((row) => row.awaitingPlacement === undefined)).toBe(true);
    expect(snapshot.analysis.orders['po-1001']).toBeDefined();
  });

  it('ADR0089 puts only the job orders without a machine in the Not placed row, on the Gantt and on the board', async () => {
    const rows = await rowsWithEntered();
    const snapshot = loadedSnapshot(rows.frame, rows.orders, [], w45);

    const gantt = notPlacedRows(buildGanttRows(snapshot)).map((row) => row.jobOrder.orderId);
    const board = boardModelOf(snapshot, w45).notPlaced.map((row) => row.jobOrder.orderId);

    expect(new Set(gantt)).toEqual(new Set(['po-N-1007']));
    expect(new Set(board)).toEqual(new Set(['po-N-1007']));
  });

  it('ADR0089 keeps the span of an order from the row list while its job orders await their chunks', async () => {
    const rows = await rowsWithEntered();
    const snapshot = loadedSnapshot(rows.frame, rows.orders, [], w45);

    const order1005 = buildGanttRows(snapshot).find(
      (row) => row.kind === 'order' && row.order.number === '1005',
    );

    if (order1005?.kind !== 'order') throw new Error('No row for order 1005');
    // 1005 starts on Mon 9 Nov 06:00 in week 46, as G1 places it.
    const span = summarySpan(jobOrderRowsOf(order1005));
    expect(span?.fromMs).toBe(Date.UTC(2026, 10, 9, 5, 0));
    expect(span).toEqual(rows.orders.find((order) => order.number === '1005')?.span);
  });
});
