// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import { describe, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  applyDraft,
  cascadeFromHere,
  draftConflicts,
  emptyDraft,
  moveInDraft,
} from '../../../src/modules/planning/gantt-draft.ts';
import {
  moveRefusalOf,
  notAllowedOf,
  pointerStart,
  previewOf,
  refusalMessage,
  stepMessage,
  tooltipText,
} from '../../../src/modules/planning/screens/gantt/gantt-move.ts';
import { createTimeScale, rangeOf } from '../../../src/modules/planning/timeline/time-scale.ts';
import { g1WithOverdueRow as withOverdueRow } from './past-fixtures.ts';

const minute = 60_000;
const mon = (hour: number, min = 0) => Date.UTC(2026, 10, 2, hour, min);

// G1's now is Mon 2 Nov 09:40 plant time (08:40Z); 1001.10 starts on Tue 3 Nov 11:30 on CNC 1.
const committed = g1Snapshot();
const nowMs = committed.nowMs;

const move = (setupStartMs: number, jobOrderId = 'jo-1001-10', equipment = 'CNC1') =>
  ({ jobOrderId, setupStartMs, equipment, source: 'pointer' }) as const;

it.each(['jo-1003-10', 'jo-1003-20'])(
  'refuses the whole move if %s has unreadable tool rates',
  (id) => {
    const snapshot = {
      ...committed,
      productionOrders: committed.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((job) =>
          job.id === id ? { ...job, toolId: 'hidden' } : job,
        ),
      })),
    };
    const first = snapshot.productionOrders
      .flatMap((order) => order.jobOrders)
      .find((job) => job.id === 'jo-1003-10');
    const request = move(Date.UTC(2026, 10, 4, 9), 'jo-1003-10', first?.equipment);
    expect(previewOf(snapshot, request, true)?.refused).toBe('TOOL_UNAVAILABLE');
    expect(moveInDraft(snapshot, emptyDraft, request).draft).toBe(emptyDraft);
    expect(moveRefusalOf(snapshot, id)).toBe('TOOL_UNAVAILABLE');
  },
);

it.each(['pointer', 'keyboard'] as const)(
  'keeps the tool and duration through a later %s move',
  (source) => {
    const snapshot = {
      ...committed,
      productionOrders: committed.productionOrders.slice(0, 1).map((order) => ({
        ...order,
        jobOrders: order.jobOrders.slice(0, 1).map((job) => ({
          ...job,
          toolId: null,
          tools: [{ toolId: 'T8', code: 'T8', name: 'Die', piecesPerCycle: '8' }],
          timesForTool: (id: string | null) =>
            new Map([
              [
                'CNC1',
                {
                  rates: job.rates,
                  plannedSetupS: 0,
                  plannedRunS: id === 'T8' ? 120 : 600,
                },
              ],
            ]),
        })),
      })),
    };
    const selected = moveInDraft(snapshot, emptyDraft, { ...move(mon(9)), toolId: 'T8' }).draft;
    const next = { ...move(mon(9, 10)), source };
    expect(previewOf(applyDraft(snapshot, selected), next, true)?.span.endMs).toBe(mon(9, 12));
    const moved = moveInDraft(snapshot, selected, next).draft;
    expect(moved.changes[0]).toMatchObject({ toolId: 'T8', runS: 120 });
    const cleared = moveInDraft(snapshot, moved, { ...next, toolId: null }).draft;
    expect(cleared.changes[0]).toMatchObject({ toolId: null, runS: 600 });
  },
);

function successorPlan(sendAheadQuantity: number) {
  const order = committed.productionOrders.find((each) => each.number === '1003');
  if (!order) throw new Error('Missing order 1003');
  const nowMs = Date.UTC(2026, 0, 1);
  const week = Array.from({ length: 7 }, (_, i) => ({
    isoWeekday: i + 1,
    start: '00:00',
    end: '00:00',
    breaks: [],
  }));
  const saved = sendAheadQuantity ? Date.UTC(2027, 2, 1, 1) : Date.UTC(2029, 0, 2);
  return {
    ...committed,
    nowMs,
    fenceMs: nowMs,
    plant: { ...committed.plant, timeZone: 'UTC' },
    settings: { ...committed.settings, leadTimeBasis: 'working' as const },
    calendar: {
      name: 'Continuous',
      versions: [{ effectiveFrom: '2025-01-01', cycleAnchor: '2025-01-06', weeks: [week] }],
      deviations: [
        {
          kind: 'nonWorking' as const,
          equipment: [sendAheadQuantity ? 'CNC1' : 'MILL1'],
          startsLocal: sendAheadQuantity ? '2026-01-01T01:00' : '2027-12-01T00:00',
          endsLocal: sendAheadQuantity ? '2027-03-01T00:00' : '2029-01-01T00:00',
        },
      ],
    },
    productionOrders: [
      {
        ...order,
        deadlineMs: saved + 60 * minute,
        operations: order.operations.map((op) => ({
          ...op,
          sendAheadQuantity: op.sequence === 10 ? sendAheadQuantity : 0,
          leadTimeS: op.sequence === 20 && !sendAheadQuantity ? 172800 : 0,
        })),
        jobOrders: order.jobOrders.map((row) => {
          const first = row.equipment === 'CNC1';
          const start = first ? nowMs : saved;
          const quantity = first ? (sendAheadQuantity ? 7 : 6) : 1;
          const cycleSeconds = first ? 600 : 60;
          const endMs =
            first && sendAheadQuantity
              ? Date.UTC(2027, 2, 1, 0, 10)
              : start + quantity * cycleSeconds * 1000;
          return {
            ...row,
            quantity,
            rates: { ...row.rates, cycleSeconds },
            plannedRunS: quantity * cycleSeconds,
            placement: { setupStartMs: start, runStartMs: start, endMs, segments: [] },
          };
        }),
      },
    ],
  };
}

it('E07-S03 Cascade from here reports when its calendar cannot reach the seventh piece', () => {
  const snapshot = successorPlan(7);
  const fromMs = Date.UTC(2027, 0, 1);
  const { draft } = moveInDraft(snapshot, emptyDraft, move(fromMs, 'jo-1003-20', 'MILL1'), {
    cascade: false,
  });
  const applied = applyDraft(snapshot, draft, { fromMs, toMs: Date.UTC(2027, 0, 8) });
  const conflict = draftConflicts(applied, draft).find((line) => line.code === 'SEND_AHEAD');
  if (!conflict) throw new Error('Missing send-ahead conflict');
  const result = cascadeFromHere(snapshot, draft, conflict);
  expect(result.refused).toBe('UNAVAILABLE');
  expect(result.draft).toBe(draft);
});

it('E07-S03 counts two working days from the predecessor in 2026 before the long shutdown', () => {
  const snapshot = successorPlan(0);
  const request = move(Date.UTC(2029, 0, 2, 0, 1), 'jo-1003-20', 'MILL1');
  const preview = previewOf(snapshot, request, true);
  const { draft } = moveInDraft(snapshot, emptyDraft, request);
  expect(preview?.span.setupStartMs).toBe(request.setupStartMs);
  expect(draft.changes[0]?.to.setupStartMs).toBe(request.setupStartMs);
});

it.each([true, false])(
  'E07-S03 refuses a move when piece seven falls beyond coverage (cascade %s)',
  (cascade) => {
    const snapshot = successorPlan(7);
    const request = move(Date.UTC(2026, 0, 1, 0, 30), 'jo-1003-20', 'MILL1');
    const preview = previewOf(snapshot, request, cascade);
    const { draft, result } = moveInDraft(snapshot, emptyDraft, request, { cascade });
    expect(preview?.refused).toBe('UNAVAILABLE');
    expect(result.stop).toEqual({ row: '1003.20', jobOrderId: 'jo-1003-20', reason: 'horizon' });
    expect(draft).toEqual(emptyDraft);
  },
);

it.each([true, false])(
  'E07-S03 refuses a move after piece six when the last piece is beyond coverage (cascade %s)',
  (cascade) => {
    const snapshot = successorPlan(6);
    const request = move(Date.UTC(2026, 0, 1, 1, 1), 'jo-1003-20', 'MILL1');
    const preview = previewOf(snapshot, request, cascade);
    const { draft, result } = moveInDraft(snapshot, emptyDraft, request, { cascade });
    expect(preview?.refused).toBe('UNAVAILABLE');
    expect(result.stop).toEqual({ row: '1003.20', jobOrderId: 'jo-1003-20', reason: 'horizon' });
    expect(draft).toEqual(emptyDraft);
  },
);

it.each([7, 6])(
  'E07-S03 leaves the draft intact when a split sibling needs shifts beyond coverage (send-ahead %s)',
  (pieces) => {
    const base = successorPlan(pieces);
    const productionOrders = base.productionOrders.map((order) => {
      const sibling = order.jobOrders.find((row) => row.equipment === 'CNC1');
      if (!sibling) throw new Error('Missing 1003.10');
      return {
        ...order,
        operations: order.operations.map((op) =>
          op.sequence === 10 ? { ...op, allowedEquipment: ['CNC1', 'CNC2'] } : op,
        ),
        jobOrders: [
          ...order.jobOrders,
          {
            ...sibling,
            id: 'split',
            displayNumber: '1003.10b',
            equipment: 'CNC2',
            quantity: 1,
            plannedRunS: 600,
            placement: { ...sibling.placement, endMs: base.nowMs + 10 * minute },
          },
        ],
      };
    });
    const snapshot = { ...base, productionOrders };
    const request = move(Date.UTC(2026, 0, 1, 0, 30), 'split', 'CNC2');
    for (const cascade of [true, false]) {
      const { draft, result } = moveInDraft(snapshot, emptyDraft, request, { cascade });
      expect(result.stop).toEqual({ row: '1003.20', jobOrderId: 'jo-1003-20', reason: 'horizon' });
      expect(draft).toEqual(emptyDraft);
      expect(previewOf(snapshot, request, cascade)?.refused).toBe('UNAVAILABLE');
    }
  },
);

it.each([true, false])(
  'E07-S03 blocks an edit when the historical lead cannot be established (cascade %s)',
  (cascade) => {
    const base = successorPlan(0);
    const snapshot = {
      ...base,
      calendar: {
        ...base.calendar,
        deviations: base.calendar.deviations.map((d) => ({
          ...d,
          startsLocal: '2026-01-01T01:00',
        })),
      },
    };
    const request = move(Date.UTC(2029, 0, 2, 0, 1), 'jo-1003-20', 'MILL1');
    expect(previewOf(snapshot, request, cascade)?.refused).toBe('UNAVAILABLE');
    expect(moveInDraft(snapshot, emptyDraft, request, { cascade }).draft).toEqual(emptyDraft);
  },
);

it('ADR0089 previews and drafts a one-minute adjustment to a job three years ahead', () => {
  const past = Date.UTC(2023, 10, 2);
  const snapshot = { ...committed, nowMs: past, fenceMs: past };
  const request = move(Date.UTC(2026, 10, 3, 10, 31));
  const preview = previewOf(snapshot, request, false);
  const { draft } = moveInDraft(snapshot, emptyDraft, request, { cascade: false });
  expect(preview?.span.setupStartMs).toBe(request.setupStartMs);
  expect(draft.changes[0]?.to).toEqual(preview?.span);
});

it('#1108 previews and drafts an undated job six weeks away, keeping the break in its working segments', () => {
  const snapshot = {
    ...committed,
    productionOrders: committed.productionOrders.slice(0, 1).map(({ deadlineMs, ...order }) => ({
      ...order,
      jobOrders: order.jobOrders.slice(0, 1).map(({ equipment, placement, ...job }) => job),
    })),
  };
  const request = move(Date.UTC(2026, 11, 14, 10, 30));
  const preview = previewOf(snapshot, request, true);
  const { draft } = moveInDraft(snapshot, emptyDraft, request);
  expect(preview?.span.setupStartMs).toBe(request.setupStartMs);
  expect(draft.changes[0]?.to).toEqual(preview?.span);
  const applied = applyDraft(snapshot, draft);
  expect(applied.productionOrders[0]?.jobOrders[0]?.placement?.segments.length).toBeGreaterThan(1);
});

describe('a move before now is refused with PAST (ADR 0089, Time before now)', () => {
  it('#1108 refuses a plant move whose start passed since the plan loaded', () => {
    const { fixture, ...plant } = committed;
    const now = Date.now();
    const snapshot = { ...plant, nowMs: now - 2 * minute, fenceMs: now };
    expect(previewOf(snapshot, move(now - minute), true)?.refused).toBe('PAST');
  });

  it('ADR0089 a setup start exactly at now is no refusal', () => {
    const preview = previewOf(committed, move(nowMs), true);

    expect(preview?.refused).toBeUndefined();
    expect(preview?.span.setupStartMs).toBeGreaterThanOrEqual(nowMs);
  });

  it('ADR0089 a setup start one minute before now is refused with PAST, in the refusal message, the tooltip and the step message', () => {
    const preview = previewOf(committed, move(nowMs - minute), true);

    expect(preview?.refused).toBe('PAST');
    expect(refusalMessage('1001.10', 'PAST')).toBe(
      'Cannot move 1001.10: it would start before now.',
    );
    expect(preview === undefined ? '' : tooltipText(preview, committed, DEFAULT_PRESENTATION)).toBe(
      'Cannot move 1001.10: it would start before now.',
    );
    expect(
      preview === undefined ? '' : stepMessage(preview, 'CNC 1', committed, DEFAULT_PRESENTATION),
    ).toBe('Cannot move 1001.10: it would start before now.');
  });

  it('ADR0089 the refused preview outlines the place the pointer asks for, as long as the row', () => {
    const preview = previewOf(committed, move(mon(6)), true);
    const row = committed.productionOrders[0]?.jobOrders[0]?.placement;

    expect(preview?.span.setupStartMs).toBe(mon(6));
    expect((preview?.span.endMs ?? 0) - mon(6)).toBe((row?.endMs ?? 0) - (row?.setupStartMs ?? 0));
  });

  it('ADR0089 an overdue row held at its own start and machine is no move, so no refusal', () => {
    const snapshot = withOverdueRow();

    const preview = previewOf(snapshot, move(mon(6)), true);

    expect(preview?.refused).toBeUndefined();
  });

  it('ADR0089 an overdue row may move to now, and one minute before now is refused', () => {
    const snapshot = withOverdueRow();

    expect(previewOf(snapshot, move(nowMs), true)?.refused).toBeUndefined();
    expect(previewOf(snapshot, move(nowMs - minute), true)?.refused).toBe('PAST');
    // Another machine at its own past start is a move into the past too.
    expect(previewOf(snapshot, move(mon(6), 'jo-1001-10', 'CNC2'), true)?.refused).toBe('PAST');
  });
});

describe('the pointer start of a drop near now (ADR 0089, Time before now)', () => {
  const week = createTimeScale({
    range: rangeOf('2026-11-02', 'week', 'Europe/Stockholm', '06:00'),
    zoom: 'week',
    timeZone: 'Europe/Stockholm',
    widthPx: 1680,
  });

  it('ADR0089 an overdue row dropped on the now line at week, now 09:40, lands at 12:00', () => {
    const snapshot = withOverdueRow();

    const startMs = pointerStart(week, nowMs, nowMs);
    const preview = previewOf(snapshot, move(startMs), true);

    expect(startMs).toBe(mon(11));
    expect(preview?.refused).toBeUndefined();
    expect(preview?.span.setupStartMs).toBe(mon(11));
  });

  it('ADR0089 a pointer at a fractional instant, as a fractional width gives, snaps without a Temporal error', () => {
    expect(pointerStart(week, mon(13, 10) + 0.4062, nowMs)).toBe(mon(15));
    expect(pointerStart(week, nowMs - minute - 0.5, nowMs)).toBeLessThan(nowMs);
  });

  it('ADR0089 a pointer after now snaps as before, and one before now stays before now', () => {
    expect(pointerStart(week, mon(13, 10), nowMs)).toBe(mon(15));
    expect(pointerStart(week, nowMs - minute, nowMs)).toBeLessThan(nowMs);
  });
});

describe('the machines a moving job order may not go to (#944)', () => {
  it("#944 are the machines outside its operation's allowed machines: Mill 1 for 1001.10, Turn", () => {
    expect(notAllowedOf(committed, 'jo-1001-10')).toEqual({
      operation: 'Turn',
      machines: new Set(['MILL1']),
    });
  });

  it('#944 leave out the machine the job order is on, also when its operation no longer allows it', () => {
    // 1001.10 sits on CNC 1; its operation now allows CNC 2 only.
    const narrowed = {
      ...committed,
      productionOrders: committed.productionOrders.map((order) => ({
        ...order,
        operations: order.operations.map((operation) =>
          operation.displayNumber === '1001.10'
            ? { ...operation, allowedEquipment: ['CNC2'] }
            : operation,
        ),
      })),
    };

    expect(notAllowedOf(narrowed, 'jo-1001-10')?.machines).toEqual(new Set(['MILL1']));
  });

  it('#944 are none without a move', () => {
    expect(notAllowedOf(committed, undefined)).toBeUndefined();
  });
});
