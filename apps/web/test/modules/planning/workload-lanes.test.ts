// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { analyzeGantt } from '../../../src/modules/planning/gantt-analysis.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { previewOf } from '../../../src/modules/planning/screens/gantt/gantt-move.ts';
import {
  bucketRow,
  utilizationText,
} from '../../../src/modules/planning/screens/gantt/gantt-workload-panel.tsx';
import {
  bucketKindOf,
  withMovePreview,
  workloadOf,
} from '../../../src/modules/planning/workload-lanes.ts';

// Week 45 in Europe/Stockholm: Mon 2 Nov 00:00 to Mon 9 Nov 00:00.
const week = { fromMs: Date.UTC(2026, 10, 1, 23), toMs: Date.UTC(2026, 10, 8, 23) };

function overtimeOnly(cnc2Start = '2026-11-03T17:00') {
  const overtime = (startsLocal: string, endsLocal: string, ...equipment: string[]) => ({
    kind: 'overtime' as const,
    startsLocal,
    endsLocal,
    equipment,
  });
  return {
    ...g1Snapshot(),
    calendar: {
      name: 'Overtime only',
      versions: [],
      deviations: [
        overtime('2026-11-03T16:00', '2026-11-03T18:00', 'CNC1'),
        overtime(cnc2Start, '2026-11-03T20:00', 'CNC2'),
        overtime('2026-11-04T06:00', '2026-11-04T15:00'),
        overtime('2026-11-05T11:00', '2026-11-05T15:00', 'CNC1'),
      ],
    },
  };
}

function bucketOf(
  buckets: ReturnType<typeof workloadOf>,
  equipment: string,
  label: string,
): (typeof buckets)[number] | undefined {
  return buckets.find((bucket) => bucket.equipment === equipment && bucket.label === label);
}

describe('the buckets of the workload lanes follow the zoom level (ADR 0089; #901)', () => {
  it('Hours and Day bucket by shift, Week by production day, 4 weeks by ISO week', () => {
    expect(bucketKindOf('hours')).toBe('shift');
    expect(bucketKindOf('day')).toBe('shift');
    expect(bucketKindOf('week')).toBe('productionDay');
    expect(bucketKindOf('4weeks')).toBe('isoWeek');
  });

  it('Quarter hours buckets by shift, Quarter by ISO week and Year by month', () => {
    expect(bucketKindOf('quarter-hours')).toBe('shift');
    expect(bucketKindOf('quarter')).toBe('isoWeek');
    expect(bucketKindOf('year')).toBe('month');
  });

  it('by ISO week at Quarter, a week that starts before the range keeps its working time', () => {
    // Quarter from Sun 1 Nov: W44 runs Mon 26 Oct to Mon 2 Nov, five open days of 8 h 15 min.
    const quarter = { fromMs: Date.UTC(2026, 9, 31, 23), toMs: Date.UTC(2027, 0, 31, 23) };

    const buckets = workloadOf(g1Snapshot(), 'quarter', quarter);

    expect(bucketOf(buckets, 'CNC1', '2026-W44')?.availableS).toBe(5 * 29_700);
  });

  it('by month, CNC1 holds the work of its four job orders of November in 2026-11, named November 2026', () => {
    const buckets = workloadOf(g1Snapshot(), 'year', week);

    // The placements of g1.expected.json on CNC1: 1001.10 5 h 30 min, 1003.10 4 h, 1004.10
    // 10 h 30 min and 1005.10 5 h 30 min of working segments.
    const november = bucketOf(buckets, 'CNC1', '2026-11');
    expect(november?.loadedS).toBe(19_800 + 14_400 + 37_800 + 19_800);
    expect(november && bucketRow(november, 'month', 'Europe/Stockholm')[0]).toBe('November 2026');
  });

  it('by shift, CNC1 holds the GT5 load of Thu 5 Nov in its shift from 06:00 to 15:00', () => {
    const buckets = workloadOf(g1Snapshot(), 'day', week);

    const thursday = bucketOf(buckets, 'CNC1', '2026-11-05 06:00 to 15:00');
    expect(thursday?.loadedS).toBe(29_700);
    expect(thursday?.availableS).toBe(29_700);
  });

  it('counts CNC2 night work, its break and adjacent overtime once alongside the plant day shift', () => {
    const base = g1Snapshot();
    const night = {
      effectiveFrom: '2026-11-02',
      cycleAnchor: '2026-11-02',
      weeks: [
        [
          {
            isoWeekday: 3,
            start: '22:00',
            end: '06:00',
            breaks: [{ start: '01:00', end: '01:30' }],
          },
        ],
      ],
    };
    const snapshot = {
      ...base,
      calendar: {
        ...base.calendar,
        machineVersions: new Map([['CNC2', [night]]]),
        deviations: [
          {
            kind: 'overtime' as const,
            equipment: ['CNC2'],
            startsLocal: '2026-11-04T21:00',
            endsLocal: '2026-11-04T23:00',
          },
        ],
      },
    };
    // 1001.20 spans Wednesday night. The range ends during the break.
    const cells = workloadOf(snapshot, 'day', {
      fromMs: Date.parse('2026-11-04T05:00Z'),
      toMs: Date.parse('2026-11-05T00:15Z'),
    });
    expect(cells.filter((cell) => cell.equipment === 'CNC2')).toMatchObject([
      { label: '2026-11-04 21:00 to 22:00 overtime', availableS: 3600, loadedS: 3600 },
      { label: '2026-11-04 22:00 to 06:00', availableS: 27_000, loadedS: 27_000 },
    ]);
    const cnc = cells.filter((cell) => cell.equipment === 'CNC1' || cell.equipment === 'CNC2');
    expect(cnc.reduce((sum, cell) => sum + cell.availableS, 0)).toBe(29_700 + 30_600);
    expect(cnc.reduce((sum, cell) => sum + cell.loadedS, 0)).toBe(21_600 + 30_600);
  });

  it('#1167 keeps overlapping machine overtime separate and shares plant overtime', () => {
    const cells = workloadOf(overtimeOnly(), 'day', {
      fromMs: Date.parse('2026-11-03T05:00Z'),
      toMs: Date.parse('2026-11-04T15:00Z'),
    });
    const shared = { label: '2026-11-04 06:00 to 15:00 overtime', availableS: 32_400 };
    expect(cells.filter((cell) => cell.equipment === 'CNC1')).toMatchObject([
      { label: '2026-11-03 16:00 to 18:00 overtime', availableS: 7200, loadedS: 7200 },
      shared,
    ]);
    expect(cells.filter((cell) => cell.equipment === 'CNC2')).toMatchObject([
      { label: '2026-11-03 17:00 to 20:00 overtime', availableS: 10_800, loadedS: 0 },
      shared,
    ]);
  });

  it('#1167 labels the overload of 1002.10 as closed during CNC1 overtime', () => {
    const cells = workloadOf(overtimeOnly(), 'hours', {
      fromMs: Date.parse('2026-11-05T10:30Z'),
      toMs: Date.parse('2026-11-05T14:00Z'),
    });
    expect(cells.filter((cell) => cell.equipment === 'CNC2')).toMatchObject([
      { label: '2026-11-05 06:00 to 06:00 closed', availableS: 0, overloadS: 12_600 },
    ]);
  });

  it('keeps the overload of committed daytime work when CNC2 switches to nights', () => {
    // On Thursday 1002.10 runs 11:30 to 15:00. Its 3 h 30 min are now wholly closed.
    const base = g1Snapshot();
    const nights = {
      effectiveFrom: '2026-11-02',
      cycleAnchor: '2026-11-02',
      weeks: [[{ isoWeekday: 4, start: '22:00', end: '06:00', breaks: [] }]],
    };
    const changed = {
      ...base,
      calendar: { ...base.calendar, machineVersions: new Map([['CNC2', [nights]]]) },
    };
    const thursday = {
      fromMs: Date.parse('2026-11-05T05:00Z'),
      toMs: Date.parse('2026-11-06T05:00Z'),
    };
    const snapshot = { ...changed, analysis: analyzeGantt(changed, thursday) };
    const shifts = workloadOf(snapshot, 'day', thursday).filter(
      (cell) => cell.equipment === 'CNC2',
    );
    const days = workloadOf(snapshot, 'week', thursday).filter((cell) => cell.equipment === 'CNC2');
    expect(days.reduce((sum, cell) => sum + cell.overloadS, 0)).toBe(12_600);
    expect(shifts.reduce((sum, cell) => sum + cell.overloadS, 0)).toBe(12_600);
    expect(shifts).toMatchObject([
      {
        label: '2026-11-05 06:00 to 22:00 closed',
        availableS: 0,
        loadedS: 0,
        overloadS: 12_600,
        utilizationPermille: null,
      },
      { label: '2026-11-05 22:00 to 06:00', availableS: 28_800, overloadS: 0 },
    ]);
  });

  it('by ISO week, CNC1 holds the load of every GT5 production day in 2026-W45', () => {
    const buckets = workloadOf(g1Snapshot(), '4weeks', week);

    // 12 600 + 21 600 + 29 700 + 8 100 seconds from Tue to Fri.
    expect(bucketOf(buckets, 'CNC1', '2026-W45')?.loadedS).toBe(72_000);
  });

  it('by shift, a range before the plan keeps its shifts open', () => {
    // Fri 30 Oct, before now and every placement of G1.
    const friday = { fromMs: Date.UTC(2026, 9, 30, 5), toMs: Date.UTC(2026, 9, 31, 5) };

    const buckets = workloadOf(g1Snapshot(), 'day', friday);

    expect(bucketOf(buckets, 'CNC1', '2026-10-30 06:00 to 15:00')?.availableS).toBe(29_700);
  });

  it('by shift, a shift the range edge cuts keeps its whole span and values', () => {
    // Thu 5 Nov 10:00 to 12:00 in the plant's zone.
    const hours = { fromMs: Date.UTC(2026, 10, 5, 9), toMs: Date.UTC(2026, 10, 5, 11) };

    const thursday = bucketOf(
      workloadOf(g1Snapshot(), 'hours', hours),
      'CNC1',
      '2026-11-05 06:00 to 15:00',
    );

    expect(thursday?.fromMs).toBe(Date.UTC(2026, 10, 5, 5));
    expect(thursday?.availableS).toBe(29_700);
    expect(thursday?.loadedS).toBe(29_700);
  });

  it('keeps the same overtime capacity and utilization when scrolling across a long deviation', () => {
    const snapshot = {
      ...g1Snapshot(),
      calendar: {
        name: 'Overtime only',
        versions: [],
        deviations: [
          {
            kind: 'overtime' as const,
            startsLocal: '2026-10-23T18:00',
            endsLocal: '2026-11-07T06:00',
          },
        ],
      },
    };
    for (const instant of ['2026-11-03T23:05Z', '2026-11-04T22:45Z']) {
      const fromMs = Date.parse(instant);
      const cells = workloadOf(snapshot, 'day', { fromMs, toMs: fromMs + 600_000 });
      expect(cells.filter((cell) => cell.equipment === 'CNC2')).toMatchObject([
        {
          fromMs: Date.parse('2026-11-03T23:00Z'),
          toMs: Date.parse('2026-11-04T23:00Z'),
          availableS: 86_400,
          // With no breaks or overnight closure, all ten hours of 1001.20 fit on Wednesday.
          loadedS: 36_000,
          utilizationPermille: 417,
        },
      ]);
    }
    // The local day of the autumn clock change is longer than the usual 24-hour margin.
    const fromMs = Date.parse('2026-10-24T22:05Z');
    const autumn = workloadOf(snapshot, 'day', { fromMs, toMs: fromMs + 600_000 });
    expect(autumn[0]).toMatchObject({
      fromMs: Date.parse('2026-10-24T22:00Z'),
      toMs: Date.parse('2026-10-25T23:00Z'),
      availableS: 90_000,
    });
  });

  it('by production day, it is the analysis of the snapshot', () => {
    const snapshot = g1Snapshot();

    expect(workloadOf(snapshot, 'week', week)).toBe(snapshot.analysis.workload);
  });
});

describe('the workload follows a move preview (plan 18, The workload lane; #901)', () => {
  // 1003.10, 4 h on CNC1 from Wed 08:00, dragged to Thu 06:00, where CNC1 is full: the cascade
  // carries 1003.20 on Mill 1 with it.
  const snapshot = g1Snapshot();
  const preview = previewOf(
    snapshot,
    {
      jobOrderId: 'jo-1003-10',
      setupStartMs: Date.UTC(2026, 10, 5, 5),
      equipment: 'CNC1',
      source: 'pointer',
    },
    true,
  );
  if (preview === undefined) throw new Error('No preview of 1003.10');
  const before = workloadOf(snapshot, 'week', week);

  it('moves the load of the dragged row from its day to the day it is dragged to', () => {
    const after = withMovePreview(snapshot, before, preview, week);

    expect(bucketOf(after, 'CNC1', '2026-11-04')?.loadedS).toBe(21_600 - 14_400);
    expect(bucketOf(after, 'CNC1', '2026-11-05')?.loadedS).toBe(29_700 + 14_400);
    expect(bucketOf(after, 'CNC1', '2026-11-05')?.overloadS).toBe(14_400);
  });

  it('recomputes the machines the move and its cascade touch, and keeps the others as they are', () => {
    const after = withMovePreview(snapshot, before, preview, week);

    // 1003.20 on Mill 1 leaves Wednesday with the cascade.
    expect(bucketOf(after, 'MILL1', '2026-11-04')?.loadedS).toBeLessThan(
      bucketOf(before, 'MILL1', '2026-11-04')?.loadedS ?? 0,
    );
    expect(bucketOf(after, 'CNC2', '2026-11-05')).toBe(bucketOf(before, 'CNC2', '2026-11-05'));
    expect(after.map((bucket) => `${bucket.equipment} ${bucket.label}`)).toEqual(
      before.map((bucket) => `${bucket.equipment} ${bucket.label}`),
    );
  });
});

describe('the workload of a move to another machine, and of a move that does not happen (#901)', () => {
  const snapshot = g1Snapshot();
  const before = workloadOf(snapshot, 'week', week);

  it('moves the load from the machine the row leaves to the machine it enters', () => {
    // 1001.10 runs on CNC1 from Tue 11:30 and may run on CNC2: the same start on CNC2.
    const preview = previewOf(
      snapshot,
      {
        jobOrderId: 'jo-1001-10',
        setupStartMs: Date.UTC(2026, 10, 3, 10, 30),
        equipment: 'CNC2',
        source: 'keyboard',
      },
      true,
    );
    if (preview === undefined) throw new Error('No preview of 1001.10');

    const after = withMovePreview(snapshot, before, preview, week);

    expect(bucketOf(before, 'CNC1', '2026-11-03')?.loadedS).toBe(12_600);
    expect(bucketOf(after, 'CNC1', '2026-11-03')?.loadedS).toBe(0);
    expect(bucketOf(after, 'CNC2', '2026-11-03')?.loadedS).toBe(12_600);
  });

  it('#1167 previews a move between overtime buckets with the same start and different ends', () => {
    const plan = overtimeOnly('2026-11-03T16:00');
    const preview = previewOf(
      plan,
      {
        jobOrderId: 'jo-1001-10',
        setupStartMs: Date.parse('2026-11-03T15:00Z'),
        equipment: 'CNC2',
        source: 'keyboard',
      },
      false,
    );
    if (preview === undefined) throw new Error('No preview of 1001.10');
    const after = withMovePreview(plan, workloadOf(plan, 'hours', week), preview, week);
    expect(bucketOf(after, 'CNC1', '2026-11-03 16:00 to 18:00 overtime')).toMatchObject({
      availableS: 7200,
      loadedS: 0,
    });
    expect(bucketOf(after, 'CNC2', '2026-11-03 16:00 to 20:00 overtime')).toMatchObject({
      availableS: 14_400,
      loadedS: 14_400,
    });
  });

  it('previews a move from the plant day shift to the night shift on CNC2', () => {
    const nights = {
      effectiveFrom: '2026-11-02',
      cycleAnchor: '2026-11-02',
      weeks: [[{ isoWeekday: 2, start: '22:00', end: '06:00', breaks: [] }]],
    };
    const plan = {
      ...snapshot,
      calendar: { ...snapshot.calendar, machineVersions: new Map([['CNC2', [nights]]]) },
    };
    const preview = previewOf(
      plan,
      {
        jobOrderId: 'jo-1001-10',
        setupStartMs: Date.parse('2026-11-03T21:00Z'),
        equipment: 'CNC2',
        source: 'keyboard',
      },
      false,
    );
    if (preview === undefined) throw new Error('No preview of 1001.10');
    const cells = workloadOf(plan, 'hours', week);
    const after = withMovePreview(plan, cells, preview, week);
    expect(bucketOf(after, 'CNC1', '2026-11-03 06:00 to 15:00')?.loadedS).toBe(0);
    expect(bucketOf(after, 'CNC2', '2026-11-03 22:00 to 06:00')).toMatchObject({
      availableS: 28_800,
      loadedS: 19_800,
    });
  });

  it('leaves the workload as it is for a move the cascade refuses', () => {
    // 1002.10 is locked.
    const preview = previewOf(
      snapshot,
      {
        jobOrderId: 'jo-1002-10',
        setupStartMs: Date.UTC(2026, 10, 4, 5),
        equipment: 'CNC2',
        source: 'keyboard',
      },
      true,
    );
    if (preview === undefined) throw new Error('No preview of 1002.10');

    expect(withMovePreview(snapshot, before, preview, week)).toBe(before);
  });

  it('says a closed bucket that holds work in closed time is over capacity', () => {
    const saturday = bucketOf(before, 'CNC1', '2026-11-07');
    if (saturday === undefined) throw new Error('No Saturday bucket');

    expect(utilizationText(saturday)).toBe('closed');
    expect(utilizationText({ ...saturday, loadedS: 3_600, overloadS: 3_600 })).toBe(
      'closed, over capacity',
    );
  });
});
