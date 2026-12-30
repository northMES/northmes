// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Temporal } from 'temporal-polyfill';
import { describe, expect, it, vi } from 'vitest';
import {
  addWork,
  availabilityOf,
  deadlineMs,
  expandCalendar,
  nextWorkingInstant,
  subtractWork,
  weeklyCalendar,
  workBetween,
} from '../src/index.ts';

/**
 * The A1 calendar of plan 07 (Monday to Friday 06:00 to 15:00, breaks 08:30 to 08:45 and 11:00
 * to 11:30, Europe/Stockholm) as the domain reads it. November 2026 has no clock change, so
 * local 06:00 is 05:00Z.
 */
const a1Input = {
  timeZone: 'Europe/Stockholm',
  weekdays: [1, 2, 3, 4, 5],
  shift: { start: '06:00', end: '15:00' },
  breaks: [
    { start: '08:30', end: '08:45' },
    { start: '11:00', end: '11:30' },
  ],
  deviations: [],
} as const;
const a1 = weeklyCalendar(a1Input);

it('CAL11 caps wall-clock resolutions at 3,400 for 40 machines on three calendars over 20 weeks', () => {
  const versions = (start: string) => [
    {
      effectiveFrom: '2027-01-01',
      cycleAnchor: '2027-01-04',
      weeks: [
        Array.from({ length: 7 }, (_, i) => [
          { isoWeekday: i + 1, start, end: '14:00', breaks: a1Input.breaks },
          {
            isoWeekday: i + 1,
            start: '14:30',
            end: '22:30',
            breaks: [
              { start: '16:00', end: '16:15' },
              { start: '19:00', end: '19:30' },
            ],
          },
        ]).flat(),
      ],
    },
  ];
  const early = versions('05:00');
  const late = versions('07:00');
  const machines = Array.from({ length: 40 }, (_, i) => `M${i}`);
  const overrides = new Map(
    machines.flatMap((code, i) => (i % 3 ? [[code, i % 3 === 1 ? early : late] as const] : [])),
  );
  const from = Date.UTC(2027, 2, 1);
  // Every resolveWallClock call converts once. Count midnight lookups too so a
  // missing date cache cannot hide behind cheap arithmetic after each lookup.
  const conversions = vi.spyOn(Temporal.PlainDateTime.prototype, 'toZonedDateTime');
  try {
    const windows = expandCalendar(
      { timeZone: 'Europe/Stockholm', versions: versions('06:00'), deviations: [] },
      from,
      from + 20 * 7 * 86_400_000,
      overrides,
    );
    const results = machines.map((code) => windows(code));
    // Two shifts with two breaks each leave six windows per day.
    for (const result of results) expect(result).toHaveLength(840);
    expect(new Set(results.map((result) => result[0]?.fromMs)).size).toBe(3);
    expect(conversions.mock.calls.length).toBeGreaterThan(0);
    expect(conversions.mock.calls.length).toBeLessThanOrEqual(3400);
  } finally {
    conversions.mockRestore();
  }
});

for (const [zone, date, start, end, from, to] of [
  ['Australia/Lord_Howe', '2027-10-03', '02:10', '03:00', '2027-10-02T15:30Z', '2027-10-02T16:00Z'],
  ['Australia/Lord_Howe', '2027-04-04', '01:45', '02:15', '2027-04-03T14:45Z', '2027-04-03T15:45Z'],
  ['America/Santiago', '2026-09-06', '00:20', '02:00', '2026-09-06T04:00Z', '2026-09-06T05:00Z'],
  [
    'Asia/Kathmandu',
    '2027-04-04',
    '01:45:00.123',
    '02:15',
    '2027-04-03T20:00:00.123Z',
    '2027-04-03T20:30Z',
  ],
] as const) {
  it(`CAL11 resolves the Sunday shift in ${zone} on ${date}`, () => {
    const calendar = weeklyCalendar({
      timeZone: zone,
      weekdays: [7],
      shift: { start, end },
      breaks: [],
    });
    const day = Date.parse(`${date}T00:00Z`);
    expect(availabilityOf(calendar, undefined, day - 86400000, day + 86400000)).toEqual([
      { fromMs: Date.parse(from), toMs: Date.parse(to) },
    ]);
  });
}

it('CAL11 collapses the skipped Friday in Apia without losing Saturday', () => {
  const calendar = weeklyCalendar({
    timeZone: 'Pacific/Apia',
    weekdays: [5, 6],
    shift: { start: '06:00', end: '14:00' },
    breaks: [],
  });
  expect(availabilityOf(calendar, undefined, Date.UTC(2011, 11, 29), Date.UTC(2012, 0, 1))).toEqual(
    [{ fromMs: Date.UTC(2011, 11, 30, 16), toMs: Date.UTC(2011, 11, 31) }],
  );
});

it('CAL11 shares plant windows while machine overtime can reopen part of a holiday', () => {
  const windows = expandCalendar(
    {
      ...a1,
      deviations: [
        { kind: 'nonWorking', startsLocal: '2026-11-02T10:00', endsLocal: '2026-11-02T15:00' },
        {
          kind: 'overtime',
          startsLocal: '2026-11-02T12:00',
          endsLocal: '2026-11-02T14:00',
          equipment: ['MILL1', 'MILL2'],
        },
        {
          kind: 'nonWorking',
          startsLocal: '2026-11-02T13:00',
          endsLocal: '2026-11-02T15:00',
          equipment: ['MILL1'],
        },
      ],
    },
    Date.UTC(2026, 10, 2, 8),
    Date.UTC(2026, 10, 2, 14),
  );
  const morning = { fromMs: Date.UTC(2026, 10, 2, 8), toMs: Date.UTC(2026, 10, 2, 9) };
  expect(windows('MILL1')).toEqual([
    morning,
    { fromMs: Date.UTC(2026, 10, 2, 11), toMs: Date.UTC(2026, 10, 2, 12) },
  ]);
  expect(windows('MILL2')).toEqual([
    morning,
    { fromMs: Date.UTC(2026, 10, 2, 11), toMs: Date.UTC(2026, 10, 2, 13) },
  ]);
  expect(windows('CNC1')).toEqual([morning]);
  expect(windows('CNC2')).toBe(windows('CNC1'));
});

it('E07-S08 TC10 changes the latest start only for date-only deadlines', () => {
  const windows = availabilityOf(
    a1,
    undefined,
    Date.UTC(2026, 10, 1, 23),
    Date.UTC(2026, 10, 15, 23),
  );
  const order = { deadlineDate: '2026-11-13' };
  const settings = { deadlineRule: 'startOfDay', shiftEndForDeadline: '15:00' } as const;
  const midnight = deadlineMs(order, settings, a1Input.timeZone);
  const shiftEnd = deadlineMs(order, { ...settings, deadlineRule: 'endOfShift' }, a1Input.timeZone);
  expect(subtractWork(windows, midnight, 146700)?.startMs).toBe(Date.UTC(2026, 10, 6, 5, 30));
  expect(subtractWork(windows, shiftEnd, 146700)?.startMs).toBe(Date.UTC(2026, 10, 9, 5, 30));
  expect(deadlineMs({ ...order, deadlineTime: '15:00' }, settings, a1Input.timeZone)).toBe(
    shiftEnd,
  );
  expect(
    deadlineMs(
      { ...order, deadlineTime: '00:00' },
      { ...settings, deadlineRule: 'endOfShift' },
      a1Input.timeZone,
    ),
  ).toBe(Date.UTC(2026, 10, 12, 23));
});

/** Week 45 of 2026 in plant time, Mon 2 Nov 00:00 to Mon 9 Nov 00:00. */
const week45 = { fromMs: Date.UTC(2026, 10, 1, 23), toMs: Date.UTC(2026, 10, 8, 23) };

/** The three windows of one A1 working day, by its UTC date. */
function a1Day(day: number) {
  return [
    { fromMs: Date.UTC(2026, 10, day, 5, 0), toMs: Date.UTC(2026, 10, day, 7, 30) },
    { fromMs: Date.UTC(2026, 10, day, 7, 45), toMs: Date.UTC(2026, 10, day, 10, 0) },
    { fromMs: Date.UTC(2026, 10, day, 10, 30), toMs: Date.UTC(2026, 10, day, 14, 0) },
  ];
}

describe('availabilityOf (ADR 0025)', () => {
  it('keeps the Sunday night shift and its Monday break when the new version starts', () => {
    const calendar = {
      timeZone: 'Europe/Stockholm',
      deviations: [],
      versions: [
        {
          effectiveFrom: '2026-11-09',
          cycleAnchor: '2026-11-09',
          weeks: [[{ isoWeekday: 1, start: '08:00', end: '10:00', breaks: [] }]],
        },
        {
          effectiveFrom: '2026-11-08',
          cycleAnchor: '2026-11-02',
          weeks: [
            [
              {
                isoWeekday: 7,
                start: '22:00',
                end: '04:00',
                breaks: [{ start: '01:00', end: '01:30' }],
              },
            ],
          ],
        },
      ],
    };
    expect(availabilityOf(calendar, undefined, week45.toMs, Date.UTC(2026, 10, 9, 12))).toEqual([
      { fromMs: week45.toMs, toMs: Date.UTC(2026, 10, 9) },
      { fromMs: Date.UTC(2026, 10, 9, 0, 30), toMs: Date.UTC(2026, 10, 9, 3) },
      { fromMs: Date.UTC(2026, 10, 9, 7), toMs: Date.UTC(2026, 10, 9, 9) },
    ]);
    expect(availabilityOf(calendar, undefined, Date.UTC(2026, 10, 1), week45.fromMs)).toEqual([]);
  });

  it('expands the A1 pattern to the shift less its breaks on each working day of week 45', () => {
    const windows = availabilityOf(a1, undefined, week45.fromMs, week45.toMs);

    expect(windows).toEqual([2, 3, 4, 5, 6].flatMap(a1Day));
  });
});

describe('addWork (ADR 0025 rule 10)', () => {
  const mill1 = availabilityOf(a1, 'MILL1', Date.UTC(2026, 10, 1, 23), Date.UTC(2026, 10, 15, 23));

  it('CAL12 lays 1006.10 from Fri 13:00 over the weekend: 10 800 s end Mon 07:00 in two segments', () => {
    const placed = addWork(mill1, Date.UTC(2026, 10, 6, 12), 10_800);

    expect(placed).toEqual({
      startMs: Date.UTC(2026, 10, 6, 12),
      endMs: Date.UTC(2026, 10, 9, 6),
      segments: [
        { fromMs: Date.UTC(2026, 10, 6, 12), toMs: Date.UTC(2026, 10, 6, 14) },
        { fromMs: Date.UTC(2026, 10, 9, 5), toMs: Date.UTC(2026, 10, 9, 6) },
      ],
    });
  });
});

describe('deviations (ADR 0025 rule 7)', () => {
  const horizon = { fromMs: Date.UTC(2026, 10, 1, 23), toMs: Date.UTC(2026, 10, 15, 23) };
  const fri1300 = Date.UTC(2026, 10, 6, 12);

  it('CAL12 a plant holiday on Mon 9 Nov moves the end of 1006.10 to Tue 07:00', () => {
    const calendar = weeklyCalendar({
      ...a1Input,
      deviations: [
        {
          kind: 'nonWorking',
          startsLocal: '2026-11-09T00:00',
          endsLocal: '2026-11-10T00:00',
          reason: 'Plant holiday',
        },
      ],
    });
    const mill1 = availabilityOf(calendar, 'MILL1', horizon.fromMs, horizon.toMs);

    expect(addWork(mill1, fri1300, 10_800)).toEqual({
      startMs: fri1300,
      endMs: Date.UTC(2026, 10, 10, 6),
      segments: [
        { fromMs: fri1300, toMs: Date.UTC(2026, 10, 6, 14) },
        { fromMs: Date.UTC(2026, 10, 10, 5), toMs: Date.UTC(2026, 10, 10, 6) },
      ],
    });
  });

  it('CAL12 Saturday overtime 06:00 to 10:00 on Mill 1 moves the end to Sat 07:00 and leaves CNC 1 as it was', () => {
    const calendar = weeklyCalendar({
      ...a1Input,
      deviations: [
        {
          kind: 'overtime',
          startsLocal: '2026-11-07T06:00',
          endsLocal: '2026-11-07T10:00',
          equipment: ['MILL1'],
        },
      ],
    });
    const mill1 = availabilityOf(calendar, 'MILL1', horizon.fromMs, horizon.toMs);
    const cnc1 = availabilityOf(calendar, 'CNC1', horizon.fromMs, horizon.toMs);

    expect(addWork(mill1, fri1300, 10_800)).toEqual({
      startMs: fri1300,
      endMs: Date.UTC(2026, 10, 7, 6),
      segments: [
        { fromMs: fri1300, toMs: Date.UTC(2026, 10, 6, 14) },
        { fromMs: Date.UTC(2026, 10, 7, 5), toMs: Date.UTC(2026, 10, 7, 6) },
      ],
    });
    expect(addWork(cnc1, fri1300, 10_800)?.endMs).toBe(Date.UTC(2026, 10, 9, 6));
  });

  it('a deviation with an empty equipment list applies to the whole plant, as one without the field', () => {
    const calendar = weeklyCalendar({
      ...a1Input,
      deviations: [
        {
          kind: 'nonWorking',
          startsLocal: '2026-11-09T00:00',
          endsLocal: '2026-11-10T00:00',
          equipment: [],
        },
      ],
    });

    expect(
      availabilityOf(calendar, 'MILL1', Date.UTC(2026, 10, 8, 23), Date.UTC(2026, 10, 9, 23)),
    ).toEqual([]);
    expect(
      availabilityOf(calendar, undefined, Date.UTC(2026, 10, 8, 23), Date.UTC(2026, 10, 9, 23)),
    ).toEqual([]);
  });

  it('a machine deviation overrides a plant-wide one: overtime on Mill 1 stays open on a plant holiday', () => {
    const calendar = weeklyCalendar({
      ...a1Input,
      deviations: [
        { kind: 'nonWorking', startsLocal: '2026-11-07T00:00', endsLocal: '2026-11-08T00:00' },
        {
          kind: 'overtime',
          startsLocal: '2026-11-07T06:00',
          endsLocal: '2026-11-07T10:00',
          equipment: ['MILL1'],
        },
      ],
    });

    expect(
      availabilityOf(calendar, 'MILL1', Date.UTC(2026, 10, 6, 23), Date.UTC(2026, 10, 7, 23)),
    ).toEqual([{ fromMs: Date.UTC(2026, 10, 7, 5), toMs: Date.UTC(2026, 10, 7, 9) }]);
    expect(
      availabilityOf(calendar, 'CNC1', Date.UTC(2026, 10, 6, 23), Date.UTC(2026, 10, 7, 23)),
    ).toEqual([]);
  });
});

describe('subtractWork, workBetween and nextWorkingInstant', () => {
  const cnc = availabilityOf(a1, 'CNC2', Date.UTC(2026, 10, 1, 23), Date.UTC(2026, 10, 15, 23));

  it('GT1 lays 1001.20 backward from Fri 15:00: 36 000 s start Thu 13:15', () => {
    const placed = subtractWork(cnc, Date.UTC(2026, 10, 6, 14), 36_000);

    expect(placed).toEqual({
      startMs: Date.UTC(2026, 10, 5, 12, 15),
      endMs: Date.UTC(2026, 10, 6, 14),
      segments: [
        { fromMs: Date.UTC(2026, 10, 5, 12, 15), toMs: Date.UTC(2026, 10, 5, 14) },
        { fromMs: Date.UTC(2026, 10, 6, 5), toMs: Date.UTC(2026, 10, 6, 7, 30) },
        { fromMs: Date.UTC(2026, 10, 6, 7, 45), toMs: Date.UTC(2026, 10, 6, 10) },
        { fromMs: Date.UTC(2026, 10, 6, 10, 30), toMs: Date.UTC(2026, 10, 6, 14) },
      ],
    });
  });

  it('GT1 lays 1001.10 backward from Thu 12:15: 19 800 s start Thu 06:00', () => {
    const placed = subtractWork(cnc, Date.UTC(2026, 10, 5, 11, 15), 19_800);

    expect(placed?.startMs).toBe(Date.UTC(2026, 10, 5, 5));
    expect(placed?.endMs).toBe(Date.UTC(2026, 10, 5, 11, 15));
  });

  it('a backward placement from closed time ends at the last working instant before it', () => {
    expect(subtractWork(cnc, Date.UTC(2026, 10, 7, 12), 3600)).toMatchObject({
      startMs: Date.UTC(2026, 10, 6, 13),
      endMs: Date.UTC(2026, 10, 6, 14),
    });
  });

  it('returns null when the windows run out before the work does', () => {
    expect(subtractWork(cnc, Date.UTC(2026, 10, 2, 7), 29_700)).toBeNull();
    expect(addWork(cnc, Date.UTC(2026, 10, 13, 12), 29_700)).toBeNull();
  });

  it('GT1 GT2 counts the wait of a row as working seconds: 1001.10 waits 4 800 s and 1003.10 24 600 s after the fence', () => {
    const fence = Date.UTC(2026, 10, 3, 8, 40);

    expect(workBetween(cnc, fence, Date.UTC(2026, 10, 3, 10, 30))).toBe(4_800);
    expect(workBetween(cnc, fence, Date.UTC(2026, 10, 4, 7))).toBe(24_600);
    expect(workBetween(cnc, Date.UTC(2026, 10, 4, 7), fence)).toBe(0);
  });

  it('snaps forward to the next working instant: a drop in a break lands at its end, a weekend at Monday 06:00', () => {
    expect(nextWorkingInstant(cnc, Date.UTC(2026, 10, 4, 7, 35))).toBe(
      Date.UTC(2026, 10, 4, 7, 45),
    );
    expect(nextWorkingInstant(cnc, Date.UTC(2026, 10, 6, 15))).toBe(Date.UTC(2026, 10, 9, 5));
    expect(nextWorkingInstant(cnc, Date.UTC(2026, 10, 4, 8))).toBe(Date.UTC(2026, 10, 4, 8));
    expect(nextWorkingInstant(cnc, Date.UTC(2026, 10, 20))).toBeNull();
  });

  it('zero work from closed time is a point at the next working instant with no segment', () => {
    expect(addWork(cnc, Date.UTC(2026, 10, 6, 15), 0)).toEqual({
      startMs: Date.UTC(2026, 10, 9, 5),
      endMs: Date.UTC(2026, 10, 9, 5),
      segments: [],
    });
  });
});
