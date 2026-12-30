// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { g1 } from '@northmes/planning-domain';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { cellsOf } from '../../../src/modules/planning/screens/board/board-cells.ts';
import { BoardLinks } from '../../../src/modules/planning/screens/board/board-links.tsx';
import { boardModelOf } from '../../../src/modules/planning/screens/board/board-rows.ts';
import { createTimeScale } from '../../../src/modules/planning/timeline/time-scale.ts';

afterEach(cleanup);

function draw(from: string, to: string, widthPx: number, snapshot = g1Snapshot()) {
  const range = { fromMs: Date.parse(from), toMs: Date.parse(to) };
  const scale = createTimeScale({
    range,
    widthPx,
    zoom: 'hours',
    timeZone: snapshot.plant.timeZone,
  });
  const machines = boardModelOf(snapshot, range).groups.flatMap((group) => group.machines);
  const lanes = new Map(
    machines.map((machine, i) => [
      machine.equipment.code,
      { cells: cellsOf(machine.blocks, scale), centerRem: i * 2.5 + 1.25 },
    ]),
  );
  return render(
    <BoardLinks orderId="po-1001" snapshot={snapshot} scale={scale} lanes={lanes} heightRem={10} />,
  ).container;
}

it('E08-S05 keeps the selected predecessor link when another order shares its cluster', () => {
  const snapshot = g1Snapshot();
  // At one pixel per minute the visible tail of 1001.10 and all of 1003.10 share one target.
  const board = draw('2026-11-04T06:50Z', '2026-11-04T10:50Z', 240, {
    ...snapshot,
    productionOrders: snapshot.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((job) =>
        job.id === 'jo-1003-10' && job.placement
          ? { ...job, placement: { ...job.placement, endMs: Date.parse('2026-11-04T07:10Z') } }
          : job,
      ),
    })),
  });
  const links = Array.from(board.querySelectorAll('[data-link]'), (g) =>
    g.getAttribute('data-link'),
  );
  expect(links).toEqual(['jo-1001-10-jo-1001-20']);
  expect(board.querySelector('[data-lead]')?.getAttribute('d')).toBe('M24 20 L70 20');
});

it.each([
  [3600, 'M74 20 L120 20'],
  [300, 'M74 20 L79 20'],
])('E08-S05 shows %i seconds of lead from the widened predecessor edge', (leadTimeS, path) => {
  const snapshot = g1Snapshot({
    ...g1,
    productionOrders: g1.productionOrders.map((order) => ({
      ...order,
      operations: order.operations.map((op) =>
        op.displayNumber === '1001.20' ? { ...op, leadTimeS } : op,
      ),
    })),
  });
  const board = draw('2026-11-04T06:00Z', '2026-11-04T10:00Z', 240, {
    ...snapshot,
    productionOrders: snapshot.productionOrders
      .filter((order) => order.number === '1001')
      .map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((job) => {
          if (job.id !== 'jo-1001-10' || !job.placement) return job;
          const start = Date.parse('2026-11-04T06:50Z');
          return {
            ...job,
            placement: { ...job.placement, setupStartMs: start, runStartMs: start },
          };
        }),
      })),
  });
  // The 24 px target ends at 74. It covers the five-minute lead but not the one-hour lead.
  expect(board.querySelector('[data-lead]')?.getAttribute('d')).toBe(path);
});

it('E08-S05 keeps the lead across the buffer with both blocks culled and drops it outside', () => {
  // 1001.10 ends at 07:00 UTC, 1001.20 starts at 08:00 UTC.
  const crossing = draw('2026-11-04T07:15Z', '2026-11-04T07:45Z', 120);
  expect(crossing.querySelector('[data-lead]')?.getAttribute('d')).toBe('M-60 20 L180 20');
  const outside = draw('2026-11-04T08:01Z', '2026-11-04T08:31Z', 120);
  expect(outside.querySelector('[data-link]')).toBeNull();
});

it('E08-S05 keeps the arrow to run start when setup overlaps lead time before the buffer', () => {
  const snapshot = g1Snapshot();
  const board = draw('2026-11-04T08:15Z', '2026-11-04T09:15Z', 120, {
    ...snapshot,
    productionOrders: snapshot.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((job) =>
        job.id === 'jo-1001-20' && job.placement
          ? { ...job, placement: { ...job.placement, runStartMs: Date.parse('2026-11-04T09:00Z') } }
          : job,
      ),
    })),
  });
  // 45 minutes into the hour, less the three-pixel arrow inset.
  expect(
    board.querySelector('[data-link="jo-1001-10-jo-1001-20"] polygon')?.getAttribute('points'),
  ).toMatch(/^87,/);
});

it('E08-S05 split successors never print two lead labels over one another', () => {
  const snapshot = g1Snapshot();
  const analysis = snapshot.analysis.jobOrders['jo-1001-20'];
  if (!analysis) throw new Error('Missing successor analysis');
  const board = draw('2026-11-04T06:00Z', '2026-11-04T12:00Z', 720, {
    ...snapshot,
    analysis: {
      ...snapshot.analysis,
      jobOrders: { ...snapshot.analysis.jobOrders, split: analysis },
    },
    productionOrders: snapshot.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.flatMap((job) =>
        job.id === 'jo-1001-20' && job.placement
          ? [
              { ...job, placement: { ...job.placement, endMs: Date.parse('2026-11-04T09:00Z') } },
              {
                ...job,
                id: 'split',
                placement: {
                  ...job.placement,
                  setupStartMs: Date.parse('2026-11-04T10:00Z'),
                  runStartMs: Date.parse('2026-11-04T10:00Z'),
                },
              },
            ]
          : [job],
      ),
    })),
  });
  expect(board.querySelectorAll('[data-lead]')).toHaveLength(2);
  // Both labels would end at 08:00 or 16 px before it. The source lane is busy with 1003.10.
  expect(board.querySelectorAll('text')).toHaveLength(1);
});

it('E08-S05 draws a working hour from the send-ahead point across the night with the successor beyond the buffer', () => {
  const snapshot = g1Snapshot({
    ...g1,
    settings: { ...g1.settings, leadTimeBasis: 'working' },
    productionOrders: g1.productionOrders.map((order) => ({
      ...order,
      operations: order.operations.map((op) =>
        op.displayNumber === '1001.10' ? { ...op, sendAheadQuantity: 300 } : op,
      ),
    })),
  });
  // 300 pieces at 30 s from 11:00 UTC finish at 13:30. Work closes at 14:00 and
  // resumes at 05:00, so the remaining half hour ends at 05:30. The scale is 20 px/h.
  const board = draw('2026-11-03T13:00Z', '2026-11-04T06:00Z', 340, snapshot);
  expect(board.querySelector('[data-lead]')?.getAttribute('d')).toBe('M10 20 L330 20');
});

it('E08-S05 split jobs wait for working lead time on their own machine', () => {
  const snapshot = g1Snapshot({
    ...g1,
    settings: { ...g1.settings, leadTimeBasis: 'working' },
    calendar: {
      ...g1.calendar,
      deviations: [
        {
          equipment: ['MILL1'],
          kind: 'nonWorking',
          reason: 'Mill service',
          startsLocal: '2026-11-04T08:00',
          endsLocal: '2026-11-04T09:00',
        },
      ],
    },
    productionOrders: g1.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.flatMap((job) =>
        job.id === 'jo-1001-20'
          ? [
              { ...job, quantity: 300 },
              { ...job, id: 'split', equipment: 'MILL1', quantity: 300 },
            ]
          : [job],
      ),
    })),
  });
  const board = draw('2026-11-04T07:00Z', '2026-11-04T10:00Z', 360, snapshot);
  // CNC2 takes a 15-minute break. The mill closes for the whole first hour.
  expect(
    [...board.querySelectorAll('[data-lead]')].map((path) => path.getAttribute('d')).sort(),
  ).toEqual(['M0 20 L150 20', 'M0 20 L240 20']);
});

it('E08-S05 omits the lead label when both candidate lanes have a block in the gap', () => {
  const snapshot = g1Snapshot();
  // 1003.10 begins as 1001.10 ends. Put another job on CNC 2 until 1001.20 starts.
  const busy = {
    ...snapshot,
    productionOrders: snapshot.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.flatMap((job) =>
        job.id === 'jo-1003-10' && job.placement
          ? [
              job,
              {
                ...job,
                id: 'other',
                equipment: 'CNC2',
                placement: { ...job.placement, endMs: Date.parse('2026-11-04T08:00Z') },
              },
            ]
          : [job],
      ),
    })),
  };
  const board = draw('2026-11-04T06:00Z', '2026-11-04T10:00Z', 240, busy);
  expect(board.querySelector('[data-lead]')).not.toBeNull();
  expect(board.querySelector('text')).toBeNull();
});

it('E08-S05 leaves the outside label of a narrow predecessor clear when the successor has no room', () => {
  const snapshot = g1Snapshot();
  const board = draw('2026-11-04T05:00Z', '2026-11-04T17:00Z', 160, {
    ...snapshot,
    productionOrders: snapshot.productionOrders.filter((order) => order.number === '1001'),
  });
  expect(board.querySelector('[data-lead]')).not.toBeNull();
  expect(board.querySelector('text')).toBeNull();
});
