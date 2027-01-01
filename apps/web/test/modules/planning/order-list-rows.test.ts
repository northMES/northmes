// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  groupedOrderRows,
  orderListRows,
  sortedOrderRows,
} from '../../../src/modules/planning/order-list-rows.ts';

it('PL3 sorts a date-only deadline by plant day and groups it with timed deadlines in its ISO week', () => {
  const g1 = g1Snapshot();
  const sample = g1.productionOrders[0];
  if (!sample) throw new Error('Missing example order');
  const snapshot = {
    ...g1,
    productionOrders: [
      { ...sample, number: 'unknown', deadlineMs: undefined, deadlineDate: undefined },
      { ...sample, number: 'tuesday', deadlineMs: Date.parse('2026-11-02T23:30Z') },
      { ...sample, number: 'monday', deadlineMs: undefined, deadlineDate: '2026-11-02' },
      { ...sample, number: 'sunday', deadlineMs: Date.parse('2026-11-01T11:00Z') },
    ],
  };
  const rows = orderListRows(snapshot);
  const sorted = (desc: boolean) =>
    sortedOrderRows(rows, { id: 'deadline', desc }).map((row) => row.order.number);
  expect(sorted(false)).toEqual(['sunday', 'monday', 'tuesday', 'unknown']);
  expect(sorted(true)).toEqual(['tuesday', 'monday', 'sunday', 'unknown']);
  expect(
    groupedOrderRows(rows, 'deadlineWeek', snapshot).map((group) => [
      group.label,
      group.rows.length,
    ]),
  ).toEqual([
    ['2026-W44', 1],
    ['2026-W45', 2],
    ['Unknown deadline', 1],
  ]);
});

it('totals deadline weeks separately by ISO year in plant time, earliest first', () => {
  const g1 = g1Snapshot();
  const snapshot = { ...g1, plant: { ...g1.plant, timeZone: 'Europe/Stockholm' } };
  const [later, earlier, sameWeek] = orderListRows(snapshot);
  if (!later || !earlier || !sameWeek) throw new Error('Expected three production orders in G1');

  // Sunday evenings in UTC, already Monday of week 1 in Stockholm.
  const rows = [
    {
      ...later,
      order: { ...later.order, deadlineMs: Date.parse('2025-12-28T23:30Z'), quantity: 7 },
    },
    {
      ...earlier,
      order: { ...earlier.order, deadlineMs: Date.parse('2024-12-29T23:30Z'), quantity: 3 },
    },
    {
      ...sameWeek,
      order: { ...sameWeek.order, deadlineMs: Date.parse('2025-01-02T12:00Z'), quantity: 2 },
    },
  ];
  expect(groupedOrderRows(rows, 'deadlineWeek', snapshot)).toMatchObject([
    { id: '2025-W01', label: '2025-W01', quantity: 5 },
    { id: '2026-W01', label: '2026-W01', quantity: 7 },
  ]);
});
