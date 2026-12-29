// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { availabilityOf, shiftBuckets } from '../src/index.ts';

const early = [{ isoWeekday: 1, start: '06:00', end: '14:00', breaks: [] }];
const late = [{ isoWeekday: 1, start: '14:00', end: '22:00', breaks: [] }];
const version = {
  effectiveFrom: '2026-12-21',
  cycleAnchor: '2026-12-28',
  weeks: [early, late] as const,
};
const calendar = { timeZone: 'UTC', deviations: [], versions: [version] };
const from = Date.UTC(2026, 11, 21);
const to = Date.UTC(2027, 0, 5);

it('TC14 alternates across week 53, including dates before the anchor', () => {
  const windows = [
    { fromMs: Date.UTC(2026, 11, 21, 14), toMs: Date.UTC(2026, 11, 21, 22) },
    { fromMs: Date.UTC(2026, 11, 28, 6), toMs: Date.UTC(2026, 11, 28, 14) },
    { fromMs: Date.UTC(2027, 0, 4, 14), toMs: Date.UTC(2027, 0, 4, 22) },
  ];
  expect(availabilityOf(calendar, undefined, from, to)).toEqual(windows);
  expect(shiftBuckets(calendar, from, to).map(({ fromMs, toMs }) => ({ fromMs, toMs }))).toEqual(
    windows,
  );
});

it('TC14 uses the odd pattern for both week 53 and week 1 only with explicit ISO parity', () => {
  const parity = { ...calendar, versions: [{ ...version, weekRule: 'isoParity' as const }] };
  expect(shiftBuckets(parity, from, to).map((bucket) => bucket.label)).toEqual([
    '2026-12-21 14:00 to 22:00',
    '2026-12-28 06:00 to 14:00',
    '2027-01-04 06:00 to 14:00',
  ]);
});
