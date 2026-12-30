// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  applyDraft,
  cascadeFromHere,
  combineInDraft,
  discardChange,
  draftChangeCount,
  draftConflicts,
  draftRowIds,
  emptyDraft,
  moveBack,
  moveInDraft,
  runPreview,
  splitRunInDraft,
} from '../../../src/modules/planning/gantt-draft.ts';
import { createDraftStore } from '../../../src/modules/planning/planning-draft.tsx';
import { g1At } from './past-fixtures.ts';

const wed = (hour: number, minute = 0) => Date.UTC(2026, 10, 4, hour, minute);
const thu = (hour: number, minute = 0) => Date.UTC(2026, 10, 5, hour, minute);

describe('the in-memory draft of the order Gantt (plan 18, Resolving a break in the draft)', () => {
  const committed = g1Snapshot();

  it('TC6 flags a split when a closure shifts only the run start and keeps successor precedence', () => {
    const split = {
      jobOrderId: 'jo-1004-10',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1004',
      displayNumber: '1004.10',
      quantity: '600',
    };
    const draft = { ...emptyDraft, splits: [split] };
    // CNC1 starts setup at 06:00 local and starts the run at 06:30.
    const review = (minute: string) => {
      const snapshot = {
        ...committed,
        calendar: {
          ...committed.calendar,
          deviations: [
            {
              kind: 'nonWorking' as const,
              equipment: ['CNC1'],
              startsLocal: `2026-11-05T06:${minute}`,
              endsLocal: '2026-11-05T06:50',
            },
          ],
        },
      };
      return draftConflicts(applyDraft(snapshot, draft), draft);
    };
    const precedence = { code: 'PRECEDENCE', rows: ['1004.10', '1004.20'] };
    expect(review('30')).toMatchObject([precedence]);
    expect(review('10')).toMatchObject([
      {
        code: 'CLOSED_TIME',
        draftRow: split.jobOrderId,
        text: expect.stringContaining('Reschedule'),
      },
      precedence,
    ]);
  });

  it('E07-S05 reports the unplaced split sibling before both saved and rescheduled successors', () => {
    const split = {
      jobOrderId: 'jo-1003-10',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1003',
      displayNumber: '1003.10',
      quantity: '300',
    };
    const splitOnly = { ...emptyDraft, splits: [split] };
    const { draft } = moveInDraft(
      committed,
      splitOnly,
      { jobOrderId: 'jo-1003-20', setupStartMs: wed(9, 16) },
      { cascade: false },
    );
    expect(draft.changes[0]?.to.setupStartMs).toBe(wed(9, 16));
    for (const pending of [splitOnly, draft]) {
      const applied = applyDraft(committed, pending);
      expect(draftConflicts(applied, pending)).toMatchObject([
        {
          code: 'PRECEDENCE',
          rows: ['1003.10', '1003.20'],
          text: expect.stringContaining('unplaced'),
        },
      ]);
      expect(applied.analysis.jobOrders['jo-1003-20']?.release).toBeUndefined();
      expect(
        applied.productionOrders.flatMap((order) => order.jobOrders).map((job) => job.id),
      ).not.toContain(split.newJobOrderId);
    }
    const evicted = {
      ...committed,
      productionOrders: committed.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((job) => {
          if (job.id !== split.jobOrderId) return job;
          const { placement, ...source } = job;
          return { ...source, awaitingPlacement: true as const };
        }),
      })),
    };
    expect(draftConflicts(applyDraft(evicted, splitOnly), splitOnly)).toMatchObject([
      { code: 'PRECEDENCE', rows: ['1003.10', '1003.20'] },
    ]);
  });

  it('E07-S05 keeps precedence after eviction whichever split sibling appears first', () => {
    const source = {
      jobOrderId: 'jo-1003-10',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1003',
      displayNumber: '1003.10',
      quantity: '100',
    };
    const sibling = {
      ...source,
      jobOrderId: 'jo-1003-10-2',
      newJobOrderId: crypto.randomUUID(),
      displayNumber: '1003.10.2',
    };
    const draft = { ...emptyDraft, splits: [source, sibling] };
    for (const evictedFirst of [true, false]) {
      const snapshot = {
        ...committed,
        productionOrders: committed.productionOrders.map((order) => ({
          ...order,
          jobOrders: order.jobOrders.flatMap((job) => {
            if (job.id !== source.jobOrderId) return [job];
            const { placement, ...saved } = job;
            const { equipment, ...rest } = saved;
            const evicted = { ...saved, quantity: 300, awaitingPlacement: true as const };
            const unplaced = {
              ...rest,
              id: sibling.jobOrderId,
              displayNumber: sibling.displayNumber,
              quantity: 300,
            };
            return evictedFirst ? [evicted, unplaced] : [unplaced, evicted];
          }),
        })),
      };
      expect(draftConflicts(applyDraft(snapshot, draft), draft)).toMatchObject([
        { code: 'PRECEDENCE', draftRow: source.jobOrderId, rows: ['1003.10', '1003.20'] },
      ]);
    }
  });

  it('E07-S05 reports LAST_PIECE when a split makes the successor finish too soon', () => {
    const split = {
      jobOrderId: 'jo-1004-20',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1004',
      displayNumber: '1004.20',
      quantity: '1199',
    };
    const draft = { ...emptyDraft, splits: [split] };
    expect(draftConflicts(applyDraft(committed, draft), draft)).toMatchObject([
      { code: 'LAST_PIECE', rows: ['1004.10', '1004.20'], draftRow: split.jobOrderId },
    ]);
  });

  it('TC6 reviews a move against the shortened run across a break without shortening the saved bar', () => {
    // 300 pieces at 24 seconds from 07:00 UTC, with a 07:30 to 07:45 break.
    const split = {
      jobOrderId: 'jo-1003-10',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1003',
      displayNumber: '1003.10',
      quantity: '300',
    };
    function overlapsAt(minute: number) {
      const { draft } = moveInDraft(
        committed,
        { ...emptyDraft, splits: [split] },
        { jobOrderId: 'jo-1005-10', setupStartMs: wed(9, minute) },
        { cascade: false },
      );
      expect(draft.changes[0]?.to.setupStartMs).toBe(wed(9, minute));
      const applied = applyDraft(committed, draft);
      const source = applied.productionOrders
        .flatMap((order) => order.jobOrders)
        .find((job) => job.id === split.jobOrderId);
      expect(source?.placement?.endMs).toBe(wed(11, 45));
      expect(source?.quantity).toBe(600);
      return draftConflicts(applied, draft)
        .filter((line) => line.code === 'OVERLAP')
        .map((line) => line.rows);
    }
    expect(overlapsAt(14)).toContainEqual(['1003.10', '1005.10']);
    expect(overlapsAt(15)).toEqual([['1004.10', '1005.10']]);
  });

  it('E07-S03 refuses the whole cascade when its successor is waiting to split', () => {
    const split = {
      jobOrderId: 'jo-1003-20',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1003',
      displayNumber: '1003.20',
      quantity: '10',
    };
    const before = { ...emptyDraft, splits: [split] };
    const { draft, result } = moveInDraft(committed, before, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(9),
    });
    expect(result.refused).toBe('SPLIT_PENDING');
    expect(draft).toEqual(before);
  });

  it('E07-S03 keeps a pending split through an unrelated cascade and lets the planner discard it alone', () => {
    const split = {
      jobOrderId: 'jo-1001-20',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 4,
      orderId: 'po-1001',
      displayNumber: '1001.20',
      quantity: '12.5',
    };
    const { draft } = moveInDraft(
      committed,
      { ...emptyDraft, splits: [split] },
      {
        jobOrderId: 'jo-1003-10',
        setupStartMs: wed(8),
      },
    );
    expect(draftChangeCount(draft)).toBe(3);
    expect(draftRowIds(draft).has(split.jobOrderId)).toBe(true);
    expect(discardChange(draft, 'jo-1003-10').splits).toEqual([split]);
    const without = discardChange(draft, split.jobOrderId);
    expect(draftChangeCount(without)).toBe(2);
    expect(draftRowIds(without).has(split.jobOrderId)).toBe(false);
  });

  it.each([true, false])(
    '#1108 uses current machine rates before cascading, same machine: %s',
    (same) => {
      const jobOrderId = 'jo-1003-10';
      const equipment = committed.equipment.find(
        (machine) =>
          same ===
          (machine.code ===
            committed.productionOrders
              .flatMap((order) => order.jobOrders)
              .find((row) => row.id === jobOrderId)?.equipment),
      )?.code;
      if (!equipment) throw new Error('Expected another machine');
      const plan = {
        ...committed,
        productionOrders: committed.productionOrders.map((order) => ({
          ...order,
          operations: order.operations.map((op) => ({
            ...op,
            allowedEquipment: [...op.allowedEquipment, equipment],
          })),
          jobOrders: order.jobOrders.map((row) =>
            row.id === jobOrderId
              ? {
                  ...row,
                  machineTimes: new Map([
                    [
                      equipment,
                      {
                        plannedSetupS: 0,
                        plannedRunS: 18000,
                        rates: { ...row.rates, cycleSeconds: row.rates.cycleSeconds * 1.25 },
                      },
                    ],
                  ]),
                }
              : row,
          ),
        })),
      };
      const { draft } = moveInDraft(plan, emptyDraft, {
        jobOrderId,
        equipment,
        setupStartMs: wed(8),
      });
      expect(draft.changes.map((change) => change.to.setupStartMs)).toEqual([wed(8), wed(13, 30)]);
      expect(
        applyDraft(plan, draft)
          .productionOrders.flatMap((order) => order.jobOrders)
          .find((row) => row.id === jobOrderId)?.plannedRunS,
      ).toBe(18000);
    },
  );

  it('#1108 keeps the restored machine run time when a planner changes only the start', () => {
    const jobOrderId = 'jo-1003-10';
    const first = moveInDraft(
      committed,
      emptyDraft,
      { jobOrderId, setupStartMs: wed(8) },
      { cascade: false },
    ).draft;
    const restored = {
      ...first,
      changes: first.changes.map((change) => ({ ...change, runS: 900 })),
    };
    const next = moveInDraft(
      committed,
      restored,
      { jobOrderId, setupStartMs: wed(9) },
      { cascade: false },
    ).draft;
    const job = applyDraft(committed, next)
      .productionOrders.flatMap((order) => order.jobOrders)
      .find((row) => row.id === jobOrderId);
    expect(job?.plannedRunS).toBe(900);
    expect(job?.placement?.endMs).toBe(wed(9, 15));
  });

  it('#900 undo and redo restore both rows of a cascade over an earlier move', () => {
    const store = createDraftStore();
    const first = moveInDraft(committed, emptyDraft, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(8),
    }).draft;
    store.set('north', first);
    const second = moveInDraft(committed, first, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(9),
    }).draft;
    store.set('north', second);
    const starts = () => store.get('north').draft.changes.map((row) => row.to.setupStartMs);
    expect(starts()).toEqual([wed(9), wed(13, 30)]);
    store.undo('north');
    expect(starts()).toEqual([wed(8), wed(12, 30)]);
    store.redo('north');
    expect(starts()).toEqual([wed(9), wed(13, 30)]);
  });

  it('#900 clearing one plant after undoing a split leaves the other plant and its history intact', () => {
    const store = createDraftStore();
    const { draft } = combineInDraft(committed, emptyDraft, ['po-1001', 'po-1005']);
    const [run] = draft.runs;
    if (!run) throw new Error('Expected the GT10 run');
    store.set('north', draft);
    store.set('south', draft);
    store.set('north', splitRunInDraft(draft, run.id));
    expect(store.get('north').draft.runs).toHaveLength(0);
    store.undo('north');
    expect(store.get('north').draft.runs[0]?.orderNumbers).toEqual(['1001', '1005']);
    store.clear('north');
    expect(store.undo('north')).toBe(false);
    expect(store.redo('north')).toBe(false);
    expect(store.get('north').draft.changes).toHaveLength(0);
    expect(store.get('south').draft.runs).toHaveLength(1);
    expect(store.undo('south')).toBe(true);
  });

  it('#900 an absent run leaves redo available, but a new move clears redo', () => {
    const store = createDraftStore();
    const { draft } = combineInDraft(committed, emptyDraft, ['po-1001', 'po-1005']);
    store.set('south', draft);
    store.undo('south');
    store.set('south', splitRunInDraft(store.get('south').draft, 'run:po-1001+po-1005'));
    expect(store.get('south').canUndo).toBe(false);
    expect(store.get('south').canRedo).toBe(true);
    store.set(
      'south',
      moveInDraft(committed, emptyDraft, {
        jobOrderId: 'jo-1003-10',
        setupStartMs: wed(8),
      }).draft,
    );
    expect(store.redo('south')).toBe(false);
  });

  it('GT3 with cascade off, a move of 1003.10 to Wed 09:00 is one change and one LEAD_TIME conflict clearing at Wed 13:30', () => {
    const { draft, result } = moveInDraft(
      committed,
      emptyDraft,
      { jobOrderId: 'jo-1003-10', setupStartMs: wed(8) },
      { cascade: false },
    );

    expect(result.refused).toBeUndefined();
    expect(draft.changes.map((change) => change.displayNumber)).toEqual(['1003.10']);
    const applied = applyDraft(committed, draft);
    expect(
      applied.productionOrders.find((o) => o.number === '1003')?.jobOrders[0]?.placement,
    ).toMatchObject({
      setupStartMs: wed(8),
      endMs: wed(12, 30),
    });
    expect(
      applied.analysis.jobOrders['jo-1003-20']?.constraints.some(
        (line) => line.code === 'LEAD_TIME',
      ),
    ).toBe(true);
    expect(draftConflicts(applied, draft)).toEqual([
      {
        code: 'LEAD_TIME',
        orderId: 'po-1003',
        rows: ['1003.10', '1003.20'],
        draftRow: 'jo-1003-10',
        laterRow: 'jo-1003-20',
        clearsAtMs: wed(12, 30),
        text: '1003.20 starts 45 min before its release from 1003.10; clears at Wed 4 Nov 13:30',
      },
    ]);
  });

  it('GT3 with cascade on, the same move is two changes and no conflict', () => {
    const { draft } = moveInDraft(committed, emptyDraft, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(8),
    });

    expect(
      draft.changes.map(({ displayNumber, to, reason }) => ({ displayNumber, to, reason })),
    ).toEqual([
      {
        displayNumber: '1003.10',
        to: { setupStartMs: wed(8), runStartMs: wed(8), endMs: wed(12, 30) },
        reason: 'moved',
      },
      {
        displayNumber: '1003.20',
        to: { setupStartMs: wed(12, 30), runStartMs: wed(12, 30), endMs: thu(6) },
        reason: 'cascade',
      },
    ]);
    expect(draftConflicts(applyDraft(committed, draft), draft)).toEqual([]);
  });

  it('Cascade from here on the LEAD_TIME line adds the second draft row and clears the conflict', () => {
    const { draft } = moveInDraft(
      committed,
      emptyDraft,
      { jobOrderId: 'jo-1003-10', setupStartMs: wed(8) },
      { cascade: false },
    );
    const [conflict] = draftConflicts(applyDraft(committed, draft), draft);
    if (conflict === undefined) throw new Error('no conflict');

    const saved = {
      ...committed,
      productionOrders: committed.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((row) =>
          row.id === 'jo-1003-20' ? { ...row, toolId: null } : row,
        ),
      })),
    };
    const { draft: cascaded } = cascadeFromHere(saved, draft, conflict);

    expect(cascaded.changes.map((change) => change.displayNumber)).toEqual(['1003.10', '1003.20']);
    expect(cascaded.changes[1]?.toolId).toBeNull();
    expect(cascaded.changes[1]?.from).toMatchObject({ setupStartMs: wed(11, 45) });
    expect(draftConflicts(applyDraft(committed, cascaded), cascaded)).toEqual([]);
  });

  it('E08-S08 Move back keeps a pending split on the successor of a moved job', () => {
    const split = {
      jobOrderId: 'jo-1003-20',
      newJobOrderId: crypto.randomUUID(),
      baseVersion: 1,
      orderId: 'po-1003',
      displayNumber: '1003.20',
      quantity: '10',
    };
    const { draft } = moveInDraft(
      committed,
      emptyDraft,
      { jobOrderId: 'jo-1003-10', setupStartMs: wed(8) },
      { cascade: false },
    );
    const both = { ...draft, splits: [split] };
    const applied = applyDraft(committed, both);
    const [conflict] = draftConflicts(applied, both);
    if (!conflict) throw new Error('Missing lead time conflict');
    const splitOnly = { ...emptyDraft, splits: [split] };
    expect(moveBack(both, conflict)).toEqual(splitOnly);
    expect(draftConflicts(applied, splitOnly)).toEqual([]);
  });

  it('Move back discards the draft change of the row that caused the conflict', () => {
    const { draft } = moveInDraft(
      committed,
      emptyDraft,
      { jobOrderId: 'jo-1003-10', setupStartMs: wed(8) },
      { cascade: false },
    );
    const [conflict] = draftConflicts(applyDraft(committed, draft), draft);
    if (conflict === undefined) throw new Error('no conflict');

    const restored = moveBack(draft, conflict);

    expect(restored.changes).toEqual([]);
    expect(applyDraft(committed, restored).productionOrders).toEqual(committed.productionOrders);
  });

  it('applies the draft and analyses it over the view range, so the workload keeps every visible day', () => {
    const { draft } = moveInDraft(committed, emptyDraft, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(8),
    });
    const week45 = { fromMs: Date.UTC(2026, 10, 1, 23), toMs: Date.UTC(2026, 10, 8, 23) };

    const applied = applyDraft(committed, draft, week45);

    expect(applied.analysis.workload).toHaveLength(21);
    expect(
      applied.analysis.workload.find((b) => b.equipment === 'MILL1' && b.label === '2026-11-05'),
    ).toMatchObject({
      loadedS: 18_580,
    });
  });

  it('Cascade from here adds only the rows that move: the earlier row stays out of the draft unless it was in it', () => {
    // 1003.20 dropped before its release with cascade off: the earlier row 1003.10 never moved.
    const { draft } = moveInDraft(
      committed,
      emptyDraft,
      { jobOrderId: 'jo-1003-20', setupStartMs: wed(10) },
      { cascade: false },
    );
    const [conflict] = draftConflicts(applyDraft(committed, draft), draft);
    if (conflict === undefined) throw new Error('no conflict');

    const { draft: cascaded, refused } = cascadeFromHere(committed, draft, conflict);

    expect(refused).toBeUndefined();
    expect(cascaded.changes.map(({ displayNumber, to }) => ({ displayNumber, to }))).toEqual([
      {
        displayNumber: '1003.20',
        to: { setupStartMs: wed(11, 45), runStartMs: wed(11, 45), endMs: thu(5, 15) },
      },
    ]);
    expect(draftConflicts(applyDraft(committed, cascaded), cascaded)).toEqual([]);
  });

  it('Cascade from here on a conflict whose earlier row is locked returns the refusal and the draft as it was', () => {
    const order = committed.productionOrders.find((each) => each.number === '1003');
    if (order === undefined) throw new Error('no 1003');
    const locked = {
      ...committed,
      productionOrders: committed.productionOrders.map((each) =>
        each.id !== order.id
          ? each
          : {
              ...each,
              operations: each.operations.map((op) =>
                op.displayNumber === '1003.10' ? { ...op, isLocked: true } : op,
              ),
            },
      ),
    };
    const { draft } = moveInDraft(
      locked,
      emptyDraft,
      { jobOrderId: 'jo-1003-20', setupStartMs: wed(10) },
      { cascade: false },
    );
    const [conflict] = draftConflicts(applyDraft(locked, draft), draft);
    if (conflict === undefined) throw new Error('no conflict');

    const result = cascadeFromHere(locked, draft, conflict);

    expect(result.refused).toBe('PINNED');
    expect(result.draft).toBe(draft);
  });

  it('a second move of a row in the draft keeps the committed span as its origin', () => {
    const first = moveInDraft(committed, emptyDraft, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(8),
    }).draft;
    const second = moveInDraft(committed, first, {
      jobOrderId: 'jo-1003-10',
      setupStartMs: wed(9),
    }).draft;

    expect(second.changes.find((change) => change.jobOrderId === 'jo-1003-10')).toMatchObject({
      from: { setupStartMs: wed(7) },
      to: { setupStartMs: wed(9) },
    });
    expect(second.changes).toHaveLength(2);
  });

  it('a refused move leaves the draft as it was', () => {
    const { draft, result } = moveInDraft(committed, emptyDraft, {
      jobOrderId: 'jo-1002-10',
      setupStartMs: thu(5),
    });

    expect(result.refused).toBe('PINNED');
    expect(draft).toBe(emptyDraft);
  });
});

describe('a draft row whose setup start passed while it waited (ADR 0089, Time before now)', () => {
  it('ADR0089 My draft lists a PAST conflict for it first, which Move back resolves', () => {
    const { draft } = moveInDraft(
      g1Snapshot(),
      emptyDraft,
      { jobOrderId: 'jo-1003-10', setupStartMs: wed(8) },
      { cascade: true },
    );
    // Now has moved on to Wed 4 Nov 10:00 plant time, past the draft's 09:00 start of 1003.10.
    const later = g1At('2026-11-04T09:00:00Z');

    const conflicts = draftConflicts(applyDraft(later, draft), draft);

    expect(conflicts[0]?.code).toBe('PAST');
    const past = conflicts.filter((conflict) => conflict.code === 'PAST');
    expect(past).toEqual([
      {
        code: 'PAST',
        orderId: 'po-1003',
        rows: ['1003.10', '1003.10'],
        draftRow: 'jo-1003-10',
        laterRow: 'jo-1003-10',
        text: '1003.10 starts at Wed 4 Nov 09:00, before now',
      },
    ]);
    const [line] = past;
    // 1003.20, which the cascade moved after it, stays in the draft.
    expect(
      (line === undefined ? [] : moveBack(draft, line).changes).map(
        (change) => change.displayNumber,
      ),
    ).toEqual(['1003.20']);
  });

  it('ADR0089 lists no PAST conflict while the draft start is now or later', () => {
    const { draft } = moveInDraft(
      g1Snapshot(),
      emptyDraft,
      { jobOrderId: 'jo-1003-10', setupStartMs: wed(8) },
      { cascade: true },
    );
    const atStart = g1At('2026-11-04T08:00:00Z');

    expect(
      draftConflicts(applyDraft(atStart, draft), draft).filter(
        (conflict) => conflict.code === 'PAST',
      ),
    ).toEqual([]);
  });
});

describe('runs in the in-memory draft (ADR 0083, plan 18 Runs)', () => {
  const committed = g1Snapshot();

  it('GT10 combineInDraft writes the run and its two moves as one change, with the setup of 1005.10 saved', () => {
    const { draft, result } = combineInDraft(committed, emptyDraft, ['po-1005', 'po-1001']);

    expect(result.refused).toBeUndefined();
    expect(draft.runs.map((run) => run.id)).toEqual(['run:po-1001+po-1005']);
    expect(
      draft.changes.map((change) => [change.displayNumber, change.runId, change.setupS]),
    ).toEqual([
      ['1005.10', 'run:po-1001+po-1005', 0],
      ['1005.20', 'run:po-1001+po-1005', undefined],
    ]);
    expect(draftChangeCount(draft)).toBe(1);
    const applied = applyDraft(committed, draft);
    const row = applied.productionOrders.find((o) => o.number === '1005')?.jobOrders[0];
    expect(row?.plannedSetupS).toBe(0);
    expect(row?.placement).toEqual({
      setupStartMs: wed(7),
      runStartMs: wed(7),
      endMs: wed(12, 45),
      segments: [
        { fromMs: wed(7), toMs: wed(7, 30) },
        { fromMs: wed(7, 45), toMs: wed(10) },
        { fromMs: wed(10, 30), toMs: wed(12, 45) },
      ],
    });
    expect(applied.runs).toEqual(draft.runs);
    expect(draftConflicts(applied, draft).map((conflict) => conflict.text)).toEqual([
      '1003.10 and 1005.10 overlap on the same machine',
    ]);
  });

  it('an order already in a run of the draft cannot join another: combineInDraft refuses with IN_RUN and names it', () => {
    const { draft } = combineInDraft(committed, emptyDraft, ['po-1001', 'po-1005']);

    const again = combineInDraft(committed, draft, ['po-1005', 'po-1001']);

    expect(again.result.refused).toBe('IN_RUN');
    expect(again.result.refusedBy).toBe('1001');
    expect(again.result.moves).toEqual([]);
    expect(again.draft).toBe(draft);
    expect(runPreview(committed, draft, ['po-1001', 'po-1005']).refused).toBe('IN_RUN');
  });

  it('runPreview computes the same result without writing, and a refusal leaves the draft as it was', () => {
    const preview = runPreview(committed, emptyDraft, ['po-1001', 'po-1005']);
    expect(preview.run?.deadlineMs).toBe(Date.UTC(2026, 10, 6, 14));
    expect(preview.run?.early.map((early) => [early.number, early.earlyByS])).toEqual([
      ['1005', 604_800],
    ]);

    const { draft, result } = combineInDraft(committed, emptyDraft, ['po-1001', 'po-1003']);
    expect(result.refused).toBe('DIFFERENT_ARTICLES');
    expect(draft).toBe(emptyDraft);
  });

  it('splitRunInDraft drops the run and its changes, and Move back on a run row does the same', () => {
    const { draft } = combineInDraft(committed, emptyDraft, ['po-1001', 'po-1005']);
    const applied = applyDraft(committed, draft);
    const [conflict] = draftConflicts(applied, draft);
    if (conflict === undefined) throw new Error('no conflict');

    expect(splitRunInDraft(draft, 'run:po-1001+po-1005')).toEqual(emptyDraft);
    expect(moveBack(draft, conflict)).toEqual(emptyDraft);
    expect(applyDraft(committed, splitRunInDraft(draft, 'run:po-1001+po-1005'))).toBe(committed);
  });
});
