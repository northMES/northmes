// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { productionDayOf } from '../../../src/modules/core/public-api.ts';

const clock = { timeZone: 'Europe/Stockholm', productionDayStart: '06:00' };

it.each([
  ['2026-10-24', '2026-10-24T04:00Z', '2026-10-25T05:00Z', '2026-10-25'],
  ['2027-03-27', '2027-03-27T05:00Z', '2027-03-28T04:00Z', '2027-03-28'],
])('CAL9 keeps the full production day of %s across the clock change', (day, start, end, next) => {
  expect(productionDayOf(Temporal.Instant.from(start), clock)).toBe(day);
  expect(productionDayOf(Temporal.Instant.from(end).subtract({ milliseconds: 1 }), clock)).toBe(
    day,
  );
  expect(productionDayOf(Temporal.Instant.from(end), clock)).toBe(next);
});
