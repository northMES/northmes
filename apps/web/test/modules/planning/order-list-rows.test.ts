// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { groupedOrderRows, orderListRows } from '../../../src/modules/planning/order-list-rows.ts';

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
