// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type CalendarVersion, expandCalendar } from '../src/calendar/calendar.ts';

function pattern(start: string): CalendarVersion[] {
  const shifts = Array.from({ length: 5 }, (_, i) => ({
    isoWeekday: i + 1,
    start,
    end: '16:00',
    breaks: [
      { start: '09:00', end: '09:15' },
      { start: '11:00', end: '11:30' },
    ],
  }));
  return [{ effectiveFrom: '2027-03-01', cycleAnchor: '2027-03-01', weeks: [shifts] }];
}

const machines = Array.from({ length: 40 }, (_, i) => `M${i}`);
const versions = pattern('06:00');
const middle = pattern('07:00');
const late = pattern('08:00');
const overrides = new Map(
  machines.flatMap((id, i) => (i % 3 ? [[id, i % 3 === 1 ? middle : late] as const] : [])),
);
const from = Date.UTC(2027, 2, 1);
const calendar = {
  timeZone: 'Europe/Stockholm',
  versions,
  deviations: [
    { kind: 'nonWorking', startsLocal: '2027-03-29T00:00', endsLocal: '2027-03-30T00:00' },
    {
      kind: 'overtime',
      startsLocal: '2027-03-29T10:00',
      endsLocal: '2027-03-29T12:00',
      equipment: machines.slice(0, 10),
    },
  ],
} as const;

function measure() {
  const start = performance.now();
  const windows = expandCalendar(calendar, from, from + 56 * 86_400_000, overrides);
  const count = machines.reduce((total, id) => total + windows(id).length, 0);
  const elapsed = performance.now() - start;
  // 39 weekdays with three windows per machine, plus ten overtime windows.
  if (count !== 4690) throw new Error(`CAL11: expected 4690 windows, received ${count}.`);
  return elapsed;
}

measure();
const median = Array.from({ length: 15 }, measure).sort((a, b) => a - b)[7];
if (median === undefined || median > 300) throw new Error(`CAL11 exceeded 300 ms: ${median} ms.`);
console.log(`CAL11: 4690 windows, median ${median.toFixed(2)} ms over 15 runs.`);
