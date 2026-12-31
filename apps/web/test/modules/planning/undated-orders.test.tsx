// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { analyzeGantt } from '../../../src/modules/planning/gantt-analysis.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { boardHoverFields } from '../../../src/modules/planning/screens/board/board-hover-card.tsx';
import { buildGanttRows } from '../../../src/modules/planning/screens/gantt/gantt-rows.ts';
import {
  findGantt,
  markerTexts,
  plant,
  renderGanttRoute,
  renderPlanningAt,
  sourceOf,
} from './gantt-fixtures.tsx';

afterEach(cleanup);

const g1 = g1Snapshot();
const base = {
  ...g1,
  productionOrders: g1.productionOrders.map((order) => {
    if (order.number !== '1003') return order;
    const { deadlineMs, deadlineDate, ...undated } = order;
    return undated;
  }),
};
const snapshot = {
  ...base,
  analysis: analyzeGantt(base, { fromMs: g1.nowMs, toMs: g1.nowMs + 7 * 86400000 }),
};

it('groups an undated order separately from deadline weeks', async () => {
  renderGanttRoute({ group: 'deadlineWeek' }, sourceOf(snapshot), 'orders');
  expect(await screen.findByText(/Unknown deadline/)).toBeDefined();
  expect(document.querySelector('[data-order="1003"]')?.closest('tr')?.textContent).toContain(
    'Unknown',
  );
});

it('shows an unknown deadline on the Gantt without a deadline marker or late band', async () => {
  renderGanttRoute({ from: '2026-11-02' }, sourceOf(snapshot));
  const row = within(await findGantt()).getByRole('row', { name: /^1003 / });
  expect(
    within(row).getByRole('gridcell', { name: /^Order 1003, .*deadline unknown$/ }),
  ).toBeDefined();
  expect(markerTexts(row, 'deadline')).toEqual([]);
  expect(markerTexts(row, 'lateBand')).toEqual([]);
});

it('does not count the formerly late order in Late only', async () => {
  renderGanttRoute({ late: 1 }, sourceOf(snapshot), 'orders');
  await screen.findByRole('heading', { name: 'No production orders match these filters' });
});

it('shows the unknown deadline in order details without a rule or slack', async () => {
  renderPlanningAt(
    planningLinks.orders.order({ plant, orderId: 'po-1003' }).href,
    sourceOf(snapshot),
  );
  const term = await screen.findByText('Deadline', { selector: 'dt' });
  expect(term.nextElementSibling?.textContent).toContain('Unknown');
  expect(screen.queryByText(/before the deadline|ERP sent the date only/)).toBeNull();
});

it('shows unknown deadline and lateness on the board', () => {
  const order = buildGanttRows(snapshot).find((row) => row.order.number === '1003');
  const job = order?.kind === 'order' ? order.subRows[0] : undefined;
  if (!job) throw new Error('Missing job of order 1003');
  const fields = boardHoverFields(job, snapshot, 'CNC 1', DEFAULT_PRESENTATION);
  expect(fields.find((field) => field.id === 'orderDeadline')?.value).toBe('Unknown');
  expect(fields.find((field) => field.id === 'lateBy')?.value).toBe('Unknown');
  const mine = boardHoverFields(
    { ...job, jobOrder: { ...job.jobOrder, reservedByMe: true } },
    snapshot,
    'CNC 1',
    DEFAULT_PRESENTATION,
  );
  expect(mine.find((field) => field.id === 'board:softLock')?.value).toBe('You');
  const held = boardHoverFields(
    { ...job, jobOrder: { ...job.jobOrder, held: true, holderId: 'planner-42' } },
    snapshot,
    'CNC 1',
    DEFAULT_PRESENTATION,
  );
  expect(held.find((field) => field.id === 'board:softLock')?.value).toBe('Another planner');
  const named = boardHoverFields(
    {
      ...job,
      jobOrder: {
        ...job.jobOrder,
        held: true,
        holderName: 'Planner A',
        takenAt: '2026-07-01T22:15:00Z',
      },
    },
    { ...snapshot, plant: { ...snapshot.plant, timeZone: 'Europe/Stockholm' } },
    'CNC 1',
    { ...DEFAULT_PRESENTATION, dateFormat: 'dmyDot', hourCycle: 'h12' },
  );
  expect(named.find((field) => field.id === 'board:softLock')?.value).toContain(
    'Planner A since 02.07.2026 12:15 am CEST',
  );
});
