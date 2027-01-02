// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { expect, it, vi } from 'vitest';
import { watchBoard } from '../../../src/modules/planning/board-refresh.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  applyDraft,
  draftConflicts,
  emptyDraft,
  moveInDraft,
} from '../../../src/modules/planning/gantt-draft.ts';
import { loadedSnapshot } from '../../../src/modules/planning/gantt-loaded.ts';
import { PlanningRefusal } from '../../../src/modules/planning/planning-preview.ts';
import { plantTimeline, releasedJob } from '../../../src/modules/planning/plant-timeline.ts';
import {
  buildGanttRows,
  orderSubtext,
} from '../../../src/modules/planning/screens/gantt/gantt-rows.ts';
import { openWindows } from '../../../src/modules/planning/timeline/availability-shading.ts';
import { workloadOf } from '../../../src/modules/planning/workload-lanes.ts';

it('E07-S01 the Gantt breaks saved deadline ties by ascending priority with blanks last', async () => {
  function edge(number: string, priority: number | null, deadlineDate = '2030-01-02') {
    return {
      node: {
        order: {
          id: number,
          number,
          priority,
          deadlineDate,
          deadlineTime: null,
          status: 'planned',
          quantity: '999999999999.999999',
        },
      },
    };
  }
  const data = {
    coreViewer: { plantPermissions: [] },
    coreCalendarDeviations: [],
    coreCalendars: [{ id: 'c', isDefault: true, timeZone: 'UTC', versions: [] }],
    coreEquipmentList: { edges: [], pageInfo: {} },
    planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
    planningGanttRows: {
      edges: [edge('10', null), edge('20', 10), edge('30', 2), edge('40', null, '2030-01-01')],
      pageInfo: {},
      totalCount: 4,
    },
  };
  const timeline = plantTimeline(
    { query: async () => ({ data }) } as unknown as Parameters<typeof plantTimeline>[0],
    'plant',
    data as unknown as Parameters<typeof plantTimeline>[2],
  );
  const { frame, orders } = await timeline.loadRows({}, { first: 20 }, { summariesOnly: true });
  const rows = buildGanttRows({
    ...frame,
    productionOrders: orders,
    analysis: { orders: {}, jobOrders: {}, workload: [] },
  });
  expect(rows.map(({ order }) => order.number)).toEqual(['40', '30', '20', '10']);
  expect(rows.map(({ order }) => orderSubtext(order, 'UTC'))).toContainEqual(
    expect.stringContaining('999999999999.999999 pcs'),
  );
});

function savedJob() {
  return {
    softLock: {
      mine: true,
      holderId: 'self',
      holderName: 'Planner A',
      takenAt: '2029-12-31T23:45:00Z',
      reservationId: 'reservation',
      expiresAt: '2030-01-01T00:00:00Z',
    },
    id: 'j',
    productionOrderId: 'o',
    version: 2,
    status: 'planned',
    name: 'Cut',
    sequence: 1,
    displayNumber: '10',
    equipmentId: 'm',
    quantity: '10',
    cycleTime: 60,
    cycleTimeEntryValue: 60,
    cycleTimeEntryUnit: 'SECOND',
    operation: {
      id: 'op',
      isLocked: false,
      version: 7,
      retoolTimeS: 60,
      fixedTimeS: 0,
      leadTimeS: 120,
      quantity: '10',
      piecesPerCycle: '1',
      cyclesPerPiece: '1',
      sendAheadQuantity: '0',
    },
    plannedSetupS: 12,
    plannedRunS: 150,
    frozenRates: {
      cycleTimeEntryValue: 240,
      cycleTimeEntryUnit: 'PIECES_PER_HOUR',
      cycleSeconds: 15,
      piecesPerCycle: '1',
      cyclesPerPiece: '1',
      planningFactor: 1,
      retoolSeconds: 10,
      fixedSeconds: 2,
    },
  };
}

it('retains the saved operation and job decimals alongside approximate timeline values', () => {
  const job = savedJob();
  job.quantity = '999999999999.999999';
  job.operation.quantity = '999999999999.999999';
  job.operation.sendAheadQuantity = '999999999999.999998';
  const { row, step } = releasedJob(
    job as unknown as Parameters<typeof releasedJob>[0],
    { planningFactorSource: 'factor', planningFactor: 1 } as Parameters<typeof releasedJob>[1],
    new Map([['m', { code: 'CNC1' }]]) as Parameters<typeof releasedJob>[2],
  );
  expect(row.quantityText).toBe('999999999999.999999');
  expect(step).toMatchObject({
    quantityText: '999999999999.999999',
    sendAheadQuantityText: '999999999999.999998',
  });
});

it('TC6 rounds one remaining piece up to two cycles using the exact frozen counts', () => {
  const job = savedJob();
  job.frozenRates.cyclesPerPiece = '100000000000.000001';
  job.frozenRates.piecesPerCycle = '100000000000';
  job.plannedRunS = 165;
  const { row } = releasedJob(
    job as unknown as Parameters<typeof releasedJob>[0],
    { planningFactorSource: 'factor', planningFactor: 1 } as Parameters<typeof releasedJob>[1],
    new Map([['m', { code: 'CNC1' }]]) as Parameters<typeof releasedJob>[2],
  );
  const plan = g1Snapshot();
  const start = Date.UTC(2026, 10, 4, 7);
  const snapshot = {
    ...plan,
    productionOrders: plan.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((source) =>
        source.id !== 'jo-1003-10'
          ? source
          : {
              ...row,
              id: source.id,
              operationId: source.operationId,
              orderId: order.id,
              displayNumber: source.displayNumber,
              placement: {
                setupStartMs: start,
                runStartMs: start + 12000,
                endMs: start + 177000,
                segments: [{ fromMs: start, toMs: start + 177000 }],
              },
            },
      ),
    })),
  };
  const split = {
    jobOrderId: 'jo-1003-10',
    newJobOrderId: crypto.randomUUID(),
    baseVersion: 2,
    orderId: 'po-1003',
    displayNumber: '1003.10',
    quantity: '9',
  };
  function overlapsAt(seconds: number) {
    const { draft } = moveInDraft(
      snapshot,
      { ...emptyDraft, splits: [split] },
      { jobOrderId: 'jo-1005-10', setupStartMs: start + seconds * 1000 },
      { cascade: false },
    );
    expect(draft.changes[0]?.to.setupStartMs).toBe(start + seconds * 1000);
    return draftConflicts(applyDraft(snapshot, draft), draft).some(
      (line) => line.code === 'OVERLAP' && line.rows.includes('1003.10'),
    );
  }
  // Twelve seconds of setup and two fifteen-second cycles.
  expect(overlapsAt(41)).toBe(true);
  expect(overlapsAt(42)).toBe(false);
});

it('E07-S01 keeps the operation number separate from the job suffix regardless of sibling order', () => {
  for (const displayNumber of ['JOB-42.10.2', 'JOB-42.10', 'JOB-42.10.3']) {
    const { row, step } = releasedJob(
      { ...savedJob(), equipmentId: null, displayNumber, assignments: [] } as unknown as Parameters<
        typeof releasedJob
      >[0],
      { planningFactorSource: 'factor', planningFactor: 1 } as Parameters<typeof releasedJob>[1],
      new Map(),
    );
    expect(row.displayNumber).toBe(displayNumber);
    expect(step.displayNumber).toBe('JOB-42.10');
  }
});

it('resolves cycle and zero setup overrides for the destination without changing saved times', () => {
  const job = {
    ...savedJob(),
    toolId: 't',
    tools: [
      { toolId: 't', piecesPerCycle: '8' },
      { toolId: 'inherit', piecesPerCycle: null },
    ],
    retoolTimeEntry: { value: 60, unit: 'SECOND' },
    assignments: [
      {
        equipmentId: 'new',
        cycleTime: 120,
        cycleTimeEntryValue: 30,
        cycleTimeEntryUnit: 'PIECES_PER_HOUR',
        retoolTime: 0,
        piecesPerCycle: '2',
      },
    ],
  };
  const { row, step } = releasedJob(
    job as unknown as Parameters<typeof releasedJob>[0],
    { planningFactorSource: 'factor', planningFactor: 0.5 } as Parameters<typeof releasedJob>[1],
    new Map([
      ['m', { code: 'M' }],
      ['new', { code: 'N', isPlannable: true }],
    ]) as Parameters<typeof releasedJob>[2],
  );
  expect(step.allowedEquipment).toEqual(['N']);
  expect(step.leadTimeS).toBe(120);
  expect(row.plannedRunS).toBe(150);
  expect(row.machineTimes.get('N')).toMatchObject({
    plannedRunS: 480,
    plannedSetupS: 0,
    rates: {
      cycleSeconds: 120,
      piecesPerCycle: 8,
      cycleTimeEntry: { value: 30, unit: 'PIECES_PER_HOUR' },
    },
  });
  expect(row.timesForTool(null).get('N')).toMatchObject({ plannedRunS: 1200, plannedSetupS: 0 });
  expect(row.timesForTool('inherit').get('N')).toMatchObject({
    plannedRunS: 1200,
    plannedSetupS: 0,
  });
});

function savedTimeline(
  overflow = false,
  plantPermissions: string[] = [],
  readOrder?: Parameters<typeof plantTimeline>[3],
  refreshBoard?: () => void,
) {
  const job = { ...savedJob(), equipmentId: 'm' as string | null };
  const assignments: { routingOperationId: string; equipmentId: string; retoolTime: number }[] = [];
  const gate: {
    beforeJobs?: () => Promise<void>;
    beforeSearch?: () => Promise<void>;
    toolCount?: number;
  } = {};
  const machineReads: unknown[] = [];
  const allDeviations: unknown[] = [];
  job.softLock.expiresAt = new Date(Date.now() + 60000).toISOString();
  const node = {
    order: { id: 'o', number: '1', status: 'released', quantity: '10', deadlineDate: null },
  };
  const batches: string[][] = [];
  const limits: number[] = [];
  const contexts: unknown[] = [];
  const rowOperations: string[] = [];
  const selections: { showArticle?: boolean; showAssignments?: boolean }[] = [];
  const client = {
    query: async ({
      query,
      variables,
      context,
    }: {
      query: { definitions: readonly { name?: { value: string } }[] };
      context?: unknown;
      variables?: {
        orderIds?: string[];
        search?: string;
        from?: string;
        jobLimit?: number;
        assignmentLimit?: number;
        first?: number;
        showArticle?: boolean;
        showAssignments?: boolean;
        showTools?: boolean;
        toolLimit?: number;
      };
    }) => {
      contexts.push(context);
      if (variables?.search) await gate.beforeSearch?.();
      if (variables?.showArticle !== undefined)
        rowOperations.push(query.definitions[0]?.name?.value ?? '');
      if (variables?.first || variables?.orderIds) selections.push(variables);
      else if (!variables?.from) machineReads.push(context);
      if (
        variables?.showAssignments &&
        (variables.assignmentLimit ?? 0) < (overflow ? 1200 : assignments.length)
      )
        throw new PlanningRefusal('planning.board.range_too_large');
      if (variables?.jobLimit) {
        if (variables.orderIds) await gate.beforeJobs?.();
        limits.push(variables.jobLimit);
        if (variables.showTools && (variables.toolLimit ?? 0) < (gate.toolCount ?? 0))
          throw new CombinedGraphQLErrors({
            errors: [
              {
                message: 'Too many tools',
                path: ['planningGanttTools'],
                extensions: { errorCode: 'planning.board.range_too_large' },
              },
            ],
          });
        if (overflow && variables.jobLimit < 1000)
          throw new PlanningRefusal('planning.board.range_too_large');
      }
      if (variables?.orderIds) batches.push(variables.orderIds);
      const placement = {
        ...job,
        operation: undefined,
        productionOrderOperationId: 'op',
        setupStartAt: '2030-01-01T08:00:00Z',
        runStartAt: '2030-01-01T08:00:12Z',
        endAt: '2030-01-01T08:02:42Z',
      };
      const day = variables?.from?.slice(0, 10);
      return {
        data: {
          coreCalendarDeviations: allDeviations,
          coreEquipmentList: {
            edges: [
              { node: { id: 'm', code: 'M', isPlannable: true, group: { id: 'g', code: 'G' } } },
            ],
            pageInfo: {},
          },
          planningGanttRows: {
            edges: variables?.orderIds
              ? [{ node }]
              : [
                  { node: { order: { ...node.order, id: 'planned', status: 'planned' } } },
                  { node },
                ],
            pageInfo: {},
            totalCount: 2,
          },
          planningUnplacedJobOrders: {
            edges: [{ node: { id: 'j', productionOrderId: 'o' } }],
            pageInfo: {},
          },
          planningGanttJobs: [{ ...job, sourceOperationId: 'source' }],
          ...(variables?.showTools && {
            planningGanttTools: [
              {
                routingOperationId: 'source',
                toolId: 't',
                code: 'T8',
                name: 'Die',
                piecesPerCycle: '8',
              },
              {
                routingOperationId: 'other',
                toolId: 'u',
                code: 'T9',
                name: 'Press',
                piecesPerCycle: null,
              },
            ],
          }),
          planningGanttAssignments: assignments,
          ...(variables?.assignmentLimit === 5000 && {
            planningGanttAssignments: Array.from({ length: 1200 }, (_, i) => ({
              routingOperationId: i === 1199 ? 'source' : `other-${i}`,
              equipmentId: 'm',
              retoolTime: 42,
            })),
          }),
          planningBoard: [
            ...(day === '2030-01-01' ? [placement] : []),
            ...Array.from({ length: overflow && readOrder && day ? 251 : 0 }, (_, n) => ({
              ...placement,
              id: `${day}.${n}`,
              productionOrderId: `other-${n}`,
              setupStartAt: `${day}T08:00:00Z`,
              runStartAt: `${day}T08:00:12Z`,
              endAt: `${day}T08:02:42Z`,
            })),
          ],
        },
      };
    },
  };
  const data = {
    coreViewer: { plantPermissions },
    coreCalendarDeviations: [],
    coreCalendars: [
      { id: 'c', isDefault: true, timeZone: 'UTC', productionDayStart: '06:00', versions: [] },
    ],
    planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
  };
  const timeline = plantTimeline(
    client as unknown as Parameters<typeof plantTimeline>[0],
    'plant',
    data as unknown as Parameters<typeof plantTimeline>[2],
    readOrder,
    refreshBoard,
  );
  return {
    timeline,
    order: node.order,
    rowOperations,
    batches,
    job,
    limits,
    selections,
    machineReads,
    contexts,
    data,
    assignments,
    gate,
    allDeviations,
  };
}

it('keeps article codes and uses the returned language only for translated names', async () => {
  const { timeline, order } = savedTimeline(false, ['core.article:read']);
  const article = { code: 'AX', name: 'Fläns', nameTranslation: { text: 'Flange', locale: 'en' } };
  Object.assign(order, { article });
  expect((await timeline.loadRows({}, { first: 20 })).orders[1]).toMatchObject({
    article: 'AX',
    articleName: { text: 'Flange', locale: 'en' },
  });
  Object.assign(article, { nameTranslation: null });
  expect(
    (await timeline.loadRows({}, { first: 20 }, { withJobsOnly: true })).orders[1]?.articleName,
  ).toEqual({ text: 'Fläns' });
});

it('replaces a full exception page before computing machine availability', async () => {
  const { timeline, data, allDeviations } = savedTimeline();
  const span = { startsLocal: '2030-01-01T08:00', endsLocal: '2030-01-01T09:00' };
  const stale = { ...span, kind: 'nonWorking', equipmentIds: [] };
  Object.assign(data, { coreCalendarDeviations: Array(25).fill(stale) });
  allDeviations.push({ ...span, kind: 'overtime', equipmentIds: ['m'] });
  const { frame } = await timeline.loadRows({}, { first: 20 });
  expect(frame.calendar.deviations).toEqual([{ ...span, kind: 'overtime', equipment: ['M'] }]);
});

it.each([{ equipmentIds: [] }, { equipmentIds: ['m'] }])(
  '#72 Day zoom counts saved overtime for %j',
  async ({ equipmentIds }) => {
    const { timeline, data } = savedTimeline();
    Object.assign(data, {
      coreCalendarDeviations: [
        {
          kind: 'overtime',
          startsLocal: '2030-01-01T08:00',
          endsLocal: '2030-01-01T09:00',
          equipmentIds,
        },
      ],
    });
    const { frame, orders } = await timeline.loadRows({}, { first: 20 });
    const from = '2030-01-01T00:00:00Z';
    const to = '2030-01-02T00:00:00Z';
    const chunk = await timeline.loadChunk(from, to, {});
    const range = { fromMs: Date.parse(from), toMs: Date.parse(to) };
    const snapshot = loadedSnapshot(frame, orders, chunk.jobOrders, range);
    expect(workloadOf(snapshot, 'day', range)).toMatchObject([
      { equipment: 'M', availableS: 3600, loadedS: 162, setupS: 12, runS: 150 },
    ]);
  },
);

it('#72 keeps machine overtime on a plant holiday without opening time on another machine', async () => {
  const { timeline, data } = savedTimeline();
  const span = { startsLocal: '2026-10-25T00:00', endsLocal: '2026-10-25T06:00' };
  Object.assign(data, {
    coreCalendarDeviations: [
      { ...span, kind: 'nonWorking', equipmentIds: [] },
      { ...span, kind: 'overtime', equipmentIds: ['m'] },
      { ...span, kind: 'overtime', equipmentIds: ['missing'], endsLocal: '2026-10-25T08:00' },
    ],
  });
  const base = data.coreCalendars[0];
  if (!base) throw new Error('Missing test calendar');
  base.timeZone = 'Europe/Stockholm';
  const { frame } = await timeline.loadRows({}, { first: 20 });
  const range = { fromMs: Date.parse('2026-10-24T22:00Z'), toMs: Date.parse('2026-10-25T07:00Z') };
  expect(openWindows(frame.calendar, frame.plant.timeZone, range, 'M')).toEqual([
    { fromMs: range.fromMs, toMs: Date.parse('2026-10-25T05:00Z') },
  ]);
  expect(openWindows(frame.calendar, frame.plant.timeZone, range, 'N')).toEqual([]);
});

it.each(['initial', 'realtime', 'already patched'])(
  '#1116 reconciles a newly placed job once before accepting the board (%s)',
  async (scenario) => {
    const reads: string[] = [];
    let refreshes = 0;
    const { timeline, limits, batches, job } = savedTimeline(
      false,
      [],
      async (id) => {
        reads.push(id);
        if (scenario === 'realtime' && reads.length === 1) return [];
        return [
          {
            ...savedJob(),
            productionOrderOperationId: 'op',
            setupStartAt: '2030-01-02T23:59:00Z',
            runStartAt: '2030-01-02T23:59:12Z',
            endAt: '2030-01-03T00:01:42Z',
          },
        ] as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof plantTimeline>[3]>>>;
      },
      () => refreshes++,
    );
    const chunks = () =>
      Promise.all([
        timeline.loadChunk('2030-01-02T00:00:00Z', '2030-01-03T00:00:00Z', {}),
        timeline.loadChunk('2030-01-03T00:00:00Z', '2030-01-04T00:00:00Z', {}),
      ]);
    expect((await chunks()).map((chunk) => chunk.jobOrders.length)).toEqual([0, 0]);
    if (scenario !== 'initial') {
      job.equipmentId = null;
      expect((await timeline.loadBoard([])).orders.map((order) => order.id)).toEqual(['o']);
      timeline.invalidate(['j']);
      await chunks();
      job.equipmentId = 'm';
    }
    if (scenario !== 'already patched') {
      await expect(timeline.loadBoard([])).rejects.toThrow('Superseded board.');
      expect(refreshes).toBe(1);
    }
    const refreshed = await chunks();
    expect(refreshed.map((chunk) => chunk.jobOrders.map((job) => job.id))).toEqual([['j'], ['j']]);
    expect((await timeline.loadBoard(['o'])).orders.map((order) => order.id)).toEqual(['o']);
    expect((await timeline.loadBoard([])).orders).toEqual([]);
    expect(refreshes).toBe(scenario === 'already patched' ? 0 : 1);
    expect(reads).toEqual(scenario === 'realtime' ? ['o', 'o'] : ['o']);
    expect(limits.filter((limit) => limit === 50)).toHaveLength(2);
    expect(batches.every((ids) => ids.length === 1 && ids[0] === 'o')).toBe(true);
  },
);

it('#97 skips an outside change only after both caches evict its chunk', async () => {
  const { timeline, job } = savedTimeline();
  job.equipmentId = null;
  await timeline.loadBoard([]);
  Object.assign(job, { id: 'old', productionOrderId: 'old-order', equipmentId: 'm' });
  const day = (offset: number) => Date.UTC(2030, 0, 1 + offset);
  const load = (offset: number) =>
    timeline.loadChunk(
      new Date(day(offset)).toISOString(),
      new Date(day(offset + 1)).toISOString(),
      {},
    );
  const old = await load(0);
  for (let i = 1; i < 32; i++) await load(i);
  const stop = timeline.watchBoardRange(day(31), day(32), [], []);
  expect(timeline.boardRange()?.hasJob('old')).toBe(true);
  expect(timeline.boardRange()?.hasOrder('old-order')).toBe(true);
  stop();
  await load(32);
  const release = timeline.watchBoardRange(day(0), day(33), old.jobOrders, []);
  expect(timeline.boardRange()?.hasJob('old')).toBe(true);
  expect(timeline.boardRange()?.hasOrder('old-order')).toBe(true);
  release();
  const detach = timeline.watchBoardRange(day(32), day(33), [], []);
  vi.useFakeTimers();
  const read = vi.fn(async () => ({
    cursor: 'next',
    changedJobOrderIds: ['old'],
    outsideProductionOrderIds: ['old-order'],
  }));
  const refresh = vi.fn();
  const unsubscribe = watchBoard(
    read,
    () => ({
      loaded: timeline.loadedJobIds,
      range: timeline.boardRange(),
      partial: true,
      refresh,
    }),
    'frame',
  );
  try {
    await vi.advanceTimersByTimeAsync(1001);
    expect(read).toHaveBeenLastCalledWith(
      'next',
      expect.objectContaining({ from: new Date(day(1)).toISOString() }),
    );
    expect(refresh).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
    vi.useRealTimers();
    detach();
  }
});

it('#97 restores a cleared search after its last read and protects the late cached match', async () => {
  const { timeline, job, gate } = savedTimeline();
  job.equipmentId = null;
  const from = '2030-01-02T00:00:00Z';
  const to = '2030-01-03T00:00:00Z';
  await timeline.loadChunk(from, to, {});
  await timeline.loadBoard([]);
  const watch = () => timeline.watchBoardRange(Date.parse(from), Date.parse(to), [], []);
  const stop = watch();
  const original = timeline.boardRange();
  expect(original?.hasOrder('planned')).toBe(false);
  stop();
  const reply = Promise.withResolvers<void>();
  gate.beforeSearch = () => reply.promise;
  const search = () => timeline.loadRows({ search: '1' }, { first: 100 }, { summariesOnly: true });
  const pending = search();
  const detach = watch();
  expect(timeline.boardRange()).toBeUndefined();
  reply.resolve();
  await pending;
  const restored = timeline.boardRange();
  expect(restored?.hasOrder('planned')).toBe(true);
  expect(restored).not.toBe(original);
  expect(timeline.boardRange()).toBe(restored);
  await search();
  expect(timeline.boardRange()?.hasOrder('planned')).toBe(true);
  expect(timeline.boardRange()).not.toBe(restored);
  detach();
  expect(timeline.boardRange()).toBeUndefined();
});

it('#97 includes retained chunks and sibling orders only while the board is settled', async () => {
  const { timeline, job } = savedTimeline(false, []);
  job.equipmentId = null;
  const from = '2030-01-02T00:00:00.000Z';
  const middle = '2030-01-03T00:00:00.000Z';
  const to = '2030-01-04T00:00:00.000Z';
  await timeline.loadChunk(from, middle, {});
  await timeline.loadChunk(middle, to, {});
  await timeline.loadBoard(['o']);
  expect(timeline.boardRange()).toBeUndefined();
  const detach = timeline.watchBoardRange(Date.parse(middle), Date.parse(to), [], []);
  expect(timeline.boardRange()).toMatchObject({ from, to });
  expect(timeline.boardRange()?.hasOrder('o')).toBe(true);
  expect(timeline.boardRange()?.hasOrder('unknown')).toBe(false);
  const pending = timeline.loadBoard([]);
  expect(timeline.boardRange()).toBeUndefined();
  await pending;
  detach();
  expect(timeline.boardRange()).toBeUndefined();
});

it('#1116 loads only unplaced, visible and draft orders and reuses their metadata across chunks', async () => {
  const reads: string[][] = [];
  let pages = 0;
  let cancelled = false;
  const client = {
    async query({
      variables,
    }: {
      variables: { orderIds?: string[]; after?: string; showArticle?: boolean };
    }) {
      const ids = (variables?.orderIds ?? []).filter((id) => !cancelled || id !== 'waiting');
      if (variables?.showArticle !== undefined) reads.push(variables.orderIds ?? []);
      if (variables && 'first' in variables && !ids.length) pages++;
      return {
        data: {
          coreEquipmentList: {
            edges: [
              { node: { id: 'm', code: 'M', isPlannable: true, group: { id: 'g', code: 'G' } } },
            ],
            pageInfo: {},
          },
          planningUnplacedJobOrders: {
            edges: [
              { node: { id: variables?.after ? 'other' : 'first', productionOrderId: 'waiting' } },
            ],
            pageInfo: { hasNextPage: !variables?.after, endCursor: 'next' },
          },
          planningGanttRows: {
            totalCount: variables?.orderIds ? ids.length : 1252,
            pageInfo: {},
            edges: ids.map((id) => ({
              node: {
                order: { id, number: id, status: 'released', quantity: '10', deadlineDate: null },
              },
            })),
          },
          planningGanttJobs: ids.flatMap((id) =>
            ['first', 'other'].map((key) => ({
              ...savedJob(),
              id: `${id}-${key}`,
              productionOrderId: id,
              equipmentId: id === 'waiting' ? null : 'm',
            })),
          ),
        },
      };
    },
  };
  const timeline = plantTimeline(
    client as unknown as Parameters<typeof plantTimeline>[0],
    'plant',
    {
      coreViewer: { plantPermissions: [] },
      coreCalendarDeviations: [],
      coreCalendars: [{ id: 'c', isDefault: true, timeZone: 'UTC', versions: [] }],
      planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
    } as unknown as Parameters<typeof plantTimeline>[2],
  );
  const load = timeline.loadBoard;
  const first = await load(['visible', 'visible', 'draft']);
  expect(first.orders.map((order) => order.id).sort()).toEqual(['draft', 'visible', 'waiting']);
  expect(
    first.orders.every((order) => order.jobOrders.length === 2 && order.operations.length === 1),
  ).toBe(true);
  expect(timeline.isPartial()).toBe(true);
  expect((await load(['next', 'draft'])).orders.map((order) => order.id).sort()).toEqual([
    'draft',
    'next',
    'waiting',
  ]);
  expect(reads.map((ids) => ids.sort())).toEqual([['draft', 'visible', 'waiting'], ['next']]);
  expect(pages).toBe(2);
  timeline.invalidate(['waiting-first']);
  await load(['next', 'draft']);
  expect(reads[2]).toEqual(['waiting']);
  expect(pages).toBe(2);
  timeline.invalidate(['incoming']);
  await load(['incoming-order']);
  expect(pages).toBe(4);
  expect(reads[3]?.sort()).toEqual(['incoming-order', 'waiting']);
  await expect(load(Array.from({ length: 1250 }, (_, i) => String(i)))).rejects.toBeInstanceOf(
    PlanningRefusal,
  );
  cancelled = true;
  timeline.invalidate(['waiting-first']);
  expect((await load(['incoming-order'])).orders.map((order) => order.id)).toEqual([
    'incoming-order',
  ]);
  expect((await load([])).orders).toEqual([]);
});

it('#1116 a reconnect starts fresh even while an older unplaced page is stuck', async () => {
  const started = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();
  let pages = 0;
  const timeline = plantTimeline(
    {
      async query({ variables }: { variables: { first?: number } }) {
        if (variables.first && ++pages === 1) {
          started.resolve();
          await pending.promise;
        }
        return {
          data: {
            coreEquipmentList: { edges: [], pageInfo: {} },
            planningUnplacedJobOrders: { edges: [], pageInfo: {} },
          },
        };
      },
    } as unknown as Parameters<typeof plantTimeline>[0],
    'plant',
    {
      coreViewer: { plantPermissions: [] },
      coreCalendarDeviations: [],
      coreCalendars: [{ id: 'c', isDefault: true, timeZone: 'UTC', versions: [] }],
      planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
    } as unknown as Parameters<typeof plantTimeline>[2],
  );
  const old = timeline.loadBoard([]);
  await started.promise;
  timeline.invalidate(null);
  const fresh = timeline.loadBoard([]);
  try {
    expect((await fresh).orders).toEqual([]);
    expect(pages).toBe(2);
  } finally {
    pending.resolve();
    await expect(old).rejects.toThrow('Superseded board.');
  }
});

it('#1108 a new frame never joins queries from a previous connection', async () => {
  const { timeline, contexts } = savedTimeline(true, ['core.routing:read', 'core.equipment:read']);
  await timeline.loadRows({}, { first: 20 });
  await timeline.loadChunk('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z', {});
  expect(contexts).toHaveLength(8);
  for (const context of contexts) expect(context).toMatchObject({ queryDeduplication: false });
});

it('does not join machine reads from before a full reset', async () => {
  const { timeline, machineReads } = savedTimeline();
  await timeline.loadRows({}, { first: 20 });
  timeline.invalidate(null);
  await timeline.loadRows({}, { first: 20 });
  expect(machineReads[1]).toMatchObject({ queryDeduplication: false });
});

it('budgets for sparse assignments and reads new machine rates after a change', async () => {
  const { timeline, selections, assignments } = savedTimeline(false, [
    'core.routing:read',
    'core.equipment:read',
  ]);
  await timeline.loadRows({}, { first: 20 });
  timeline.invalidate(['j']);
  assignments.push(
    { routingOperationId: 'source', equipmentId: 'other', retoolTime: 30 },
    { routingOperationId: 'source', equipmentId: 'm', retoolTime: 42 },
  );
  const refreshed = await timeline.loadRows({}, { first: 20 });
  expect(selections[3]).toMatchObject({ showAssignments: true, assignmentLimit: 1 });
  expect(refreshed.orders[1]?.jobOrders[0]?.machineTimes?.get('M')?.plannedSetupS).toBe(42);
  timeline.invalidate(['j']);
  await timeline.loadRows({}, { first: 20 });
  expect(selections.at(-1)).toMatchObject({ orderIds: ['o'], assignmentLimit: 2 });
  expect(selections).toHaveLength(7);
});

it('discards the assignment estimate and delayed retry when the frame resets', async () => {
  const { timeline, selections, assignments, gate } = savedTimeline(false, [
    'core.routing:read',
    'core.equipment:read',
  ]);
  const read = () => timeline.loadRows({}, { first: 20 });
  await read();
  timeline.invalidate(['j']);
  assignments.push(
    { routingOperationId: 'source', equipmentId: 'other', retoolTime: 30 },
    { routingOperationId: 'source', equipmentId: 'm', retoolTime: 42 },
  );
  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<void>();
  gate.beforeJobs = () => {
    started.resolve();
    return delayed.promise;
  };
  const old = read();
  await started.promise;
  timeline.invalidate(null);
  delayed.resolve();
  await expect(old).rejects.toThrow('Superseded order page.');
  delete gate.beforeJobs;
  assignments.pop();
  await read();
  expect(selections.at(-1)).toMatchObject({ assignmentLimit: 300 });
  timeline.invalidate(['j']);
  await read();
  expect(selections.at(-1)).toMatchObject({ assignmentLimit: 1 });
});

it.each(['jobs', 'assignments'])(
  'sizes the third page after shared operations overflow the %s limit',
  async (overflow) => {
    const limits: number[] = [];
    const { data } = savedTimeline(false, ['core.routing:read', 'core.equipment:read']);
    const timeline = plantTimeline(
      {
        async query({
          variables,
        }: {
          variables: {
            after?: string;
            first?: number;
            orderIds?: string[];
            assignmentLimit: number;
            jobLimit: number;
          };
        }) {
          if (variables.first) {
            const start = Number(variables.after ?? 0);
            const edges = Array.from({ length: 100 }, (_, i) => {
              const id = String(start + i);
              return { node: { order: { id, number: id, quantity: '1', status: 'released' } } };
            });
            return {
              data: {
                planningGanttRows: {
                  edges,
                  pageInfo: { hasNextPage: start < 200, endCursor: String(start + 100) },
                  totalCount: 300,
                },
              },
            };
          }
          if (!variables.orderIds)
            return { data: { coreEquipmentList: { edges: [], pageInfo: {} } } };
          limits.push(variables.assignmentLimit);
          const later = variables.orderIds[0] !== '0';
          const count = later && overflow === 'jobs' ? 5 : 4;
          const machines = later && overflow === 'assignments' ? 2 : 1;
          // Each pair of orders uses the same four routing operations.
          const jobs = variables.orderIds.flatMap((id) =>
            Array.from({ length: count }, (_, n) => ({
              ...savedJob(),
              id: `${id}.${n}`,
              productionOrderId: id,
              equipmentId: null,
              sourceOperationId: `${Math.floor(Number(id) / 2)}.${n % 4}`,
            })),
          );
          const assignments = [...new Set(jobs.map((job) => job.sourceOperationId))].flatMap(
            (routingOperationId) =>
              Array.from({ length: machines }, (_, m) => ({
                routingOperationId,
                equipmentId: String(m),
              })),
          );
          if (jobs.length > variables.jobLimit || assignments.length > variables.assignmentLimit)
            throw new PlanningRefusal('planning.board.range_too_large');
          return { data: { planningGanttJobs: jobs, planningGanttAssignments: assignments } };
        },
      } as unknown as Parameters<typeof plantTimeline>[0],
      'plant',
      data as unknown as Parameters<typeof plantTimeline>[2],
    );
    for (const after of ['0', '100', '200']) {
      const page = await timeline.loadRows({}, { first: 100, after }, { fullPages: true });
      expect(page.orders).toHaveLength(100);
    }
    expect(limits).toEqual([1200, 200, 1500, overflow === 'jobs' ? 200 : 400]);
  },
);

it('ignores a late overflow when sizing the next board page', async () => {
  const reads: unknown[] = [];
  const started = Promise.withResolvers<void>();
  const stale = Promise.withResolvers<never>();
  const client = {
    async query({ variables }: { variables?: { showArticle?: boolean; jobLimit?: number } }) {
      if (variables?.jobLimit) {
        reads.push(variables);
        if (reads.length === 1) {
          started.resolve();
          return stale.promise;
        }
        return { data: { planningGanttJobs: [], planningGanttTools: [] } };
      }
      if (variables?.showArticle) {
        const edges = Array.from({ length: 100 }, (_, i) => ({
          node: { order: { id: String(i), number: String(i), status: 'released', quantity: '10' } },
        }));
        return { data: { planningGanttRows: { edges, pageInfo: {}, totalCount: 100 } } };
      }
      return { data: { coreEquipmentList: { edges: [], pageInfo: {} } } };
    },
  };
  const timeline = plantTimeline(
    client as unknown as Parameters<typeof plantTimeline>[0],
    'plant',
    {
      coreViewer: {
        plantPermissions: [
          'core.routing:read',
          'core.equipment:read',
          'core.article:read',
          'core.tool:read',
        ],
      },
      coreCalendarDeviations: [],
      coreCalendars: [{ id: 'c', isDefault: true, timeZone: 'UTC', versions: [] }],
      planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
    } as unknown as Parameters<typeof plantTimeline>[2],
  );
  const load = () => timeline.loadRows({}, { first: 100 }, { fullPages: true });
  const pending = load();
  await started.promise;
  timeline.invalidate(null);
  stale.reject(new PlanningRefusal('planning.board.range_too_large'));
  await expect(pending).rejects.toThrow('Superseded order page');
  await load();
  expect(reads).toEqual([reads[0], reads[0]]);
});

it.each([
  [1, 1],
  [4, 1],
  [4, 2],
  [4, 3],
  [4, 4],
  [4, 5],
  [4, 'board'],
  [4, 'gantt'],
  [4, 'single extra job'],
  [4, 'recurring extra job'],
  [4, 'extra operation every fourth page'],
  [4, 'bursts'],
  [4, 'alternating'],
  [4, 'outlier'],
  [4, 'oversized order'],
  [4, 'two oversized orders'],
  [4, 'clustered oversized orders'],
  [4, 'tools refused first'],
  [4, 'pathless refusal'],
  [4, 'assignments refused first'],
  [4, 'uniformly dense'],
  [5, 1],
  [21, 1],
] as const)(
  'loads and refreshes orders with %i jobs per order and tool density %s',
  async (count, density) => {
    const clustered = density === 'clustered oversized orders';
    const toolsFirst = density === 'tools refused first' || density === 'pathless refusal';
    const assignmentsFirst = density === 'assignments refused first';
    const two = density === 'two oversized orders' || clustered || toolsFirst || assignmentsFirst;
    const large = clustered ? ['37', '38'] : two ? ['0', '50'] : ['0'];
    const oversized = two || density === 'oversized order';
    const distinct = density === 'extra operation every fourth page';
    const uneven = distinct || density === 'single extra job' || density === 'recurring extra job';
    const gantt = density === 'gantt' || density === 'bursts' || uneven;
    function jobsAt(id: string) {
      if (oversized && large.includes(id)) return 100;
      if (!uneven || Number(id) % 20 !== 0) return count;
      const page = Number(id) / 20;
      if (distinct) return [5, 3, 4, 4][page % 4] ?? 4;
      if (density === 'single extra job') return page === 0 ? 5 : page === 3 ? 3 : 4;
      // 21 groups of three pages, including the final ten-order page.
      return [5, 3, 4][page % 3] ?? 4;
    }
    const operationsAt = (id: string) =>
      distinct || oversized ? jobsAt(id) : Math.min(count, jobsAt(id));
    function toolsAt(start: number) {
      if (density === 'uniformly dense') return 13;
      if (oversized) return jobsAt(String(start)) === 100 ? 51 : 1;
      if (density === 'gantt' || uneven) return 5;
      if (density === 'bursts') {
        const page = Math.floor(start / 20);
        return page % 3 === 2 ? Math.min(5, 2 + Math.floor(page / 3)) : 1;
      }
      if (density === 'board') return 5;
      if (density === 'alternating') return (Math.floor(start / 100) % 2) + 1;
      if (density === 'outlier') return start === 0 ? 3 : 1;
      return density;
    }
    const total = count === 21 || oversized ? 100 : 1250;
    const reads: string[][] = [];
    const limits: unknown[] = [];
    const pages: number[] = [];
    let version = 1;
    const client = {
      async query({
        variables,
      }: {
        variables: {
          after?: string;
          first?: number;
          orderIds?: string[];
          showArticle?: boolean;
          assignmentLimit?: number;
          showAssignments?: boolean;
          toolLimit?: number;
          showTools?: boolean;
          jobLimit?: number;
        };
      }) {
        if (variables.orderIds) {
          reads.push(variables.orderIds);
          const { orderIds, ...bounds } = variables;
          const densityAt = (id: string) => toolsAt(Number(oversized ? id : orderIds[0]));
          const toolCount = orderIds.reduce((sum, id) => sum + operationsAt(id) * densityAt(id), 0);
          limits.push(bounds);
          const jobs = orderIds.reduce((sum, id) => sum + jobsAt(id), 0);
          const operations = orderIds.reduce((sum, id) => sum + operationsAt(id), 0);
          if (
            density === 'pathless refusal' &&
            variables.showTools &&
            (variables.toolLimit ?? 0) < toolCount
          )
            throw new PlanningRefusal('planning.board.range_too_large');
          if (toolsFirst && variables.showTools && (variables.toolLimit ?? 0) < toolCount)
            throw new CombinedGraphQLErrors({
              errors: [
                {
                  message: 'Too many tools',
                  path: ['planningGanttTools'],
                  extensions: { errorCode: 'planning.board.range_too_large' },
                },
              ],
            });
          if (
            assignmentsFirst &&
            variables.showAssignments &&
            (variables.assignmentLimit ?? 0) < operations * 3
          )
            throw new CombinedGraphQLErrors({
              errors: [
                {
                  message: 'Too many assignments',
                  path: ['planningGanttAssignments'],
                  extensions: { errorCode: 'planning.board.range_too_large' },
                },
              ],
            });
          if (variables.jobLimit && variables.jobLimit < jobs)
            throw new CombinedGraphQLErrors({
              errors: [
                {
                  message: 'Too many jobs',
                  path: ['planningGanttJobs'],
                  extensions: { errorCode: 'planning.board.range_too_large' },
                },
              ],
            });
          if (
            count === 4 &&
            variables.showAssignments !== false &&
            (variables.assignmentLimit ?? 0) < operations * 3
          )
            throw new PlanningRefusal('planning.board.range_too_large');
          if (variables.showTools && (variables.toolLimit ?? 0) < toolCount) {
            if (!oversized && density !== 'uniformly dense')
              throw new PlanningRefusal('planning.board.range_too_large');
            throw new CombinedGraphQLErrors({
              errors: [
                {
                  message: 'Too many tools',
                  path: ['planningGanttTools'],
                  extensions: { errorCode: 'planning.board.range_too_large' },
                },
              ],
            });
          }
          return {
            data: {
              ...(count === 4 && {
                planningGanttAssignments: orderIds.flatMap((id) =>
                  Array.from({ length: operationsAt(id) * 3 }, (_, n) => ({
                    routingOperationId: `op-${id}.${n % operationsAt(id)}`,
                    equipmentId: `machine-${Math.floor(n / operationsAt(id))}`,
                  })),
                ),
              }),
              ...(variables.showTools && {
                planningGanttTools: variables.orderIds.flatMap((id) =>
                  Array.from({ length: operationsAt(id) * densityAt(id) }, (_, n) => ({
                    routingOperationId: `op-${id}.${n % operationsAt(id)}`,
                    toolId: `t-${id}.${n}`,
                    piecesPerCycle: '2',
                  })),
                ),
              }),
              planningGanttJobs: variables.orderIds.flatMap((id) =>
                Array.from({ length: jobsAt(id) }, (_, n) => ({
                  ...savedJob(),
                  id: `${id}.${n}`,
                  sourceOperationId: `op-${id}.${n % operationsAt(id)}`,
                  productionOrderId: id,
                  equipmentId: null,
                  version,
                  softLock: version === 2 ? savedJob().softLock : null,
                })),
              ),
            },
          };
        }
        if (variables.showArticle !== undefined) {
          const start = Number(variables.after ?? 0);
          pages.push(start);
          if (!variables.first) throw new Error('Missing order page size');
          const end = Math.min(start + variables.first, total);
          return {
            data: {
              planningGanttRows: {
                edges: Array.from({ length: end - start }, (_, n) => {
                  const id = String(start + n);
                  return {
                    node: { id, order: { id, number: id, status: 'released', quantity: '10' } },
                  };
                }),
                pageInfo: { hasNextPage: end < total, endCursor: String(end) },
                totalCount: total,
              },
            },
          };
        }
        return { data: { coreEquipmentList: { edges: [], pageInfo: {} } } };
      },
    };
    const timeline = plantTimeline(
      client as unknown as Parameters<typeof plantTimeline>[0],
      'plant',
      {
        coreViewer: {
          plantPermissions: [
            'core.routing:read',
            'core.equipment:read',
            'core.tool:read',
            'core.article:read',
          ],
        },
        coreCalendarDeviations: [],
        coreCalendars: [{ id: 'c', isDefault: true, timeZone: 'UTC', versions: [] }],
        planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
      } as unknown as Parameters<typeof plantTimeline>[2],
    );
    async function board() {
      const options = gantt ? undefined : { fullPages: true, withJobsOnly: density === 'board' };
      let page = await timeline.loadRows({}, { first: 100 }, options);
      const orders = [...page.orders];
      while (page.pageInfo.hasNextPage && page.pageInfo.endCursor) {
        page = await timeline.loadRows({}, { first: 100, after: page.pageInfo.endCursor }, options);
        orders.push(...page.orders);
      }
      return orders;
    }
    const rows = await board();
    if (density === 'uniformly dense') {
      expect(rows.flatMap((order) => order.jobOrders)).toHaveLength(5000);
      expect(rows.at(-1)?.jobOrders.at(-1)?.tools).toHaveLength(13);
      const request = (jobLimit: number, toolLimit: number) => ({
        jobLimit,
        toolLimit,
        assignmentLimit: jobLimit * 3,
        showAssignments: true,
        showTools: true,
      });
      const half = request(200, 2600);
      expect(limits).toEqual([
        request(400, 400),
        request(400, 1600),
        request(400, 5000),
        request(345, 1035),
        request(220, 660),
        request(160, 480),
        request(130, 390),
        request(24, 312),
        request(48, 624),
        request(100, 1300),
        ...Array(24).fill(half),
      ]);
      timeline.invalidate(null);
      limits.length = 0;
      expect((await board()).at(-1)?.jobOrders.at(-1)?.tools).toHaveLength(13);
      expect(limits).toEqual(Array(25).fill(half));
      return;
    }
    if (oversized) {
      expect(rows.flatMap((order) => order.jobOrders)).toHaveLength(two ? 592 : 496);
      for (const id of large) expect(rows[Number(id)]?.jobOrders[0]?.tools).toBeUndefined();
      expect(rows[1]?.jobOrders[0]?.tools).toMatchObject([{ toolId: 't-1.0' }]);
      expect(rows[99]?.jobOrders[3]?.tools).toMatchObject([{ toolId: 't-99.3' }]);
      const request = (jobLimit: number, toolLimit: number) => ({
        jobLimit,
        toolLimit,
        assignmentLimit: jobLimit * 3,
        showAssignments: true,
        showTools: true,
      });
      const group = [
        ...[345, 220, 160, 130, 115, 105, 100].map((n) => request(n, n * 3)),
        request(100, 5000),
        { ...request(100, 1), showTools: false },
        ...[100, 105, 110, 125, 155, 220].map((n) => request(n, n * 3)),
      ];
      if (clustered) {
        expect(rows[36]?.jobOrders[0]?.tools).toMatchObject([{ toolId: 't-36.0' }]);
        expect(limits).not.toContainEqual(expect.objectContaining({ assignmentLimit: 5000 }));
        return;
      }
      expect(limits).toEqual([
        request(400, 400),
        ...(toolsFirst ? [request(400, 1600), request(400, 5000)] : [request(500, 500)]),
        ...(two ? [] : [request(500, 5000)]),
        ...group,
        ...(two ? group : [request(345, 1035)]),
      ]);
      return;
    }
    expect(rows.flatMap((order) => order.jobOrders)).toHaveLength(total * count);
    expect(rows.at(-1)?.jobOrders.at(-1)?.tools).toMatchObject(
      Array.from({ length: toolsAt(total - 1) }, (_, n) => ({
        toolId: `t-${total - 1}.${count * (n + 1) - 1}`,
      })),
    );
    if (density !== 1) {
      // Price this exact sequence in web-operations.test.ts, including the failed probe.
      const request = (jobLimit: number, toolLimit: number) => ({
        jobLimit,
        assignmentLimit: jobLimit * 3,
        toolLimit,
        showAssignments: true,
        showTools: true,
      });
      if (gantt) {
        const full = request(81, 405);
        const light = request(81, 81);
        const last = request(40, 200);
        if (uneven) expect(rows[0]?.jobOrders[4]?.tools).toHaveLength(5);
        // A dense page every third request must not keep restarting TimelineJobs.
        expect(pages).toHaveLength(63);
        expect(limits).toEqual([
          full,
          ...(density === 'bursts' ? [light, light] : []),
          ...Array(density === 'bursts' ? 60 : 61).fill(full),
          last,
        ]);
        timeline.invalidate(null);
        limits.length = 0;
        expect((await board()).flatMap((order) => order.jobOrders)).toHaveLength(5000);
        expect(limits).toEqual([...Array(62).fill(full), last]);
        return;
      }
      const tools = density === 'board' ? 5 : typeof density === 'number' ? density : 2;
      const full = request(400, 400 * tools);
      const last = request(200, 200 * tools);
      const light = request(400, 400);
      const high = request(400, 1600);
      if (density === 'outlier') {
        expect(limits).toEqual([
          light,
          high,
          request(400, 1200),
          request(400, 1200),
          ...Array(9).fill(light),
          request(200, 200),
        ]);
        return;
      }
      const alternating = density === 'alternating';
      expect(limits).toEqual(
        density === 'board'
          ? [...Array(12).fill(full), last]
          : [
              ...(alternating ? [light] : []),
              light,
              high,
              ...(tools > 4 ? [request(400, 5000)] : []),
              ...Array(alternating ? 10 : 11).fill(full),
              last,
            ],
      );
      timeline.invalidate(null);
      limits.length = 0;
      expect(await board()).toHaveLength(1250);
      expect(limits).toEqual([...Array(12).fill(full), last]);
      return;
    }
    if (count === 1) {
      // One distinct operation and tool per order, including twelve full pages.
      expect(reads.map((ids) => ids.length)).toEqual([...Array(12).fill(100), 50]);
      return;
    }
    if (count === 5) {
      // Only the first page probes four jobs per order. Later pages keep the higher bound.
      expect(reads).toHaveLength(14);
      return;
    }
    if (count === 21) {
      expect(rows[99]?.jobOrders[20]?.id).toBe('99.20');
      timeline.invalidate(['99.20']);
      version = 2;
      expect((await board())[99]?.jobOrders[20]?.version).toBe(2);
      return;
    }
    expect(reads).toHaveLength(13);
    expect(timeline.isPartial()).toBe(false);
    reads.length = pages.length = 0;
    version = 2;
    timeline.invalidate(['1249.2', '1249.3']);
    expect((await board())[1249]?.jobOrders[2]).toMatchObject({ version: 2, reservedByMe: true });
    version = 3;
    timeline.invalidate(['1249.2', '501.1']);
    const orders = await board();
    expect(orders[1249]?.jobOrders[2]?.reservedByMe).toBeUndefined();
    expect(orders[501]?.jobOrders[1]?.version).toBe(3);
    expect(orders[0]?.jobOrders[0]?.version).toBe(1);
    expect(reads).toEqual([['1249'], ['501'], ['1249']]);
    expect(pages).toEqual([1200, 500, 1200]);
  },
);

it.each([
  { permissions: ['core.routing:read'], article: false, assignments: false },
  { permissions: ['core.equipment:read', 'core.article:read'], article: true, assignments: false },
  { permissions: ['core.equipment:read', 'core.routing:read'], article: false, assignments: true },
])(
  'requests only permitted timeline details for $permissions',
  async ({ permissions, article, assignments }) => {
    const { timeline, selections } = savedTimeline(false, permissions);
    const page = await timeline.loadRows({}, { first: 20 });
    expect(selections).toMatchObject([
      { showArticle: article },
      { showAssignments: assignments, showTools: false },
    ]);
    expect(page.orders[1]?.jobOrders[0]?.id).toBe('j');
    if (!article) expect(page.orders[1]?.article).toBe('Article unavailable');
  },
);

it('E07-S01 requests deadline, priority and number on every Gantt page and filtered search', async () => {
  const { timeline, selections } = savedTimeline();
  await timeline.loadRows({}, { first: 100 });
  await timeline.loadRows({}, { first: 100, after: 'next' });
  await timeline.loadRows({ search: 'ABC' }, { first: 100 });
  const orderBy = [{ field: 'DEADLINE' }, { field: 'PRIORITY' }, { field: 'NUMBER' }];
  expect(selections.filter((s) => s.showArticle !== undefined)).toMatchObject([
    { first: 20, orderBy },
    { first: 20, after: 'next', orderBy },
    { first: 20, search: 'ABC', orderBy },
  ]);
});

it('keeps board orders separate from Gantt rows even at the same page size', async () => {
  const { timeline, selections, rowOperations } = savedTimeline(false);
  await timeline.loadRows({}, { first: 100 }, { fullPages: true });
  await timeline.loadRows({}, { first: 100 }, { fullPages: true, withJobsOnly: true });
  await timeline.loadRows(
    { search: 'ABC' },
    { first: 100 },
    { summariesOnly: true, withJobsOnly: true },
  );
  expect(selections).toMatchObject([
    { withJobsOnly: false },
    {},
    { withJobsOnly: true },
    { withJobsOnly: true, search: 'ABC' },
  ]);
  expect(selections[2]).not.toHaveProperty('orderBy');
  expect(selections[3]).not.toHaveProperty('orderBy');
  expect(rowOperations).toEqual(['TimelineRows', 'TimelineBoardRows', 'TimelineBoardRows']);
});

it('loads only the operation’s tools on a dense page for a planner with tool access', async () => {
  const { timeline, selections } = savedTimeline(true, [
    'core.routing:read',
    'core.equipment:read',
    'core.tool:read',
    'core.article:read',
  ]);
  const page = await timeline.loadRows({}, { first: 100 }, { fullPages: true });
  expect(selections).toContainEqual(expect.objectContaining({ showTools: true, toolLimit: 5000 }));
  expect(page.orders[1]?.jobOrders[0]?.tools).toMatchObject([{ toolId: 't' }]);
});

it('keeps the saved job and machine rates when one order exceeds 5,000 tool choices', async () => {
  const { timeline, selections, gate, job } = savedTimeline(false, [
    'core.routing:read',
    'core.equipment:read',
    'core.tool:read',
    'core.article:read',
  ]);
  gate.toolCount = 5100;
  Object.assign(job, { toolId: 't' });
  const page = await timeline.loadRows({}, { first: 100 }, { fullPages: true });
  const saved = page.orders[1]?.jobOrders[0];
  expect(saved?.toolId).toBe('t');
  expect(saved?.tools).toBeUndefined();
  expect(saved?.machineTimes?.get('M')?.plannedSetupS).toBe(42);
  expect(
    selections.filter((read) => 'assignmentLimit' in read && read.assignmentLimit === 5000),
  ).toHaveLength(1);
  expect(selections.at(-1)).toMatchObject({ showTools: false, jobLimit: 2000 });
});

it('can load a page with 1200 assignments without exceeding the single request limit', async () => {
  const { timeline, selections } = savedTimeline(true, [
    'core.routing:read',
    'core.equipment:read',
  ]);
  const page = await timeline.loadRows({}, { first: 100 }, { fullPages: true });
  expect(selections).toContainEqual(expect.objectContaining({ assignmentLimit: 5000 }));
  expect(page.orders[1]?.jobOrders[0]?.machineTimes?.get('M')?.plannedSetupS).toBe(42);
});

it('retries dense pages and chunks with higher bounds and reads the frozen placement', async () => {
  const { timeline, limits } = savedTimeline(true);
  await timeline.loadRows({}, { first: 20 });
  const chunk = await timeline.loadChunk('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z', {});
  expect(limits).toEqual([100, 2000, 50, 250, 5000]);
  expect(chunk.jobOrders[0]).toMatchObject({
    operationId: 'op',
    rates: { cycleSeconds: 15 },
    plannedSetupS: 12,
    plannedRunS: 150,
  });
});

it('patches two dense chunks once per order as jobs enter and leave their ranges', async () => {
  const reads: string[] = [];
  let start = '2030-01-02T00:00:00Z';
  let end = '2030-01-02T01:00:00Z';
  const { timeline, limits } = savedTimeline(true, [], async (id) => {
    reads.push(id);
    return [
      {
        ...savedJob(),
        productionOrderOperationId: 'op',
        setupStartAt: start,
        runStartAt: start,
        endAt: end,
      },
    ] as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof plantTimeline>[3]>>>;
  });
  const both = () =>
    Promise.all([
      timeline.loadChunk('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z', {}),
      timeline.loadChunk('2030-01-02T00:00:00Z', '2030-01-03T00:00:00Z', {}),
    ]);
  expect((await both()).map((chunk) => chunk.jobOrders.length)).toEqual([252, 251]);
  timeline.invalidate(['j']);
  const moved = await both();
  expect(moved.map((chunk) => chunk.jobOrders.length)).toEqual([251, 252]);
  expect(moved[1].jobOrders[0]?.placement?.setupStartMs).toBe(Date.parse('2030-01-02T00:00:00Z'));
  start = '2030-01-01T23:00:00Z';
  timeline.invalidate(['j']);
  expect((await both()).map((chunk) => chunk.jobOrders.length)).toEqual([252, 252]);
  start = '2030-01-03T01:00:00Z';
  end = '2030-01-03T02:00:00Z';
  timeline.invalidate(['j']);
  expect((await both()).map((chunk) => chunk.jobOrders.length)).toEqual([251, 251]);
  expect(reads).toEqual(['o', 'o', 'o']);
  expect(limits).toEqual([50, 50, 250, 250, 5000, 5000]);
});

it('retries a failed incremental read and removes jobs that are no longer placed', async () => {
  let attempts = 0;
  const { timeline, limits } = savedTimeline(false, [], async () => {
    if (++attempts === 1) throw new Error('offline');
    return [];
  });
  const load = () => timeline.loadChunk('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z', {});
  expect((await load()).jobOrders.some((job) => job.id === 'j')).toBe(true);
  timeline.invalidate(['j']);
  await expect(load()).rejects.toThrow('offline');
  expect((await load()).jobOrders.some((job) => job.id === 'j')).toBe(false);
  expect(limits).toEqual([50]);
  timeline.invalidate(null);
  expect((await load()).jobOrders.some((job) => job.id === 'j')).toBe(true);
  expect(limits).toEqual([50, 50]);
});

it('loads board filter matches without fetching released jobs twice', async () => {
  const { timeline, batches } = savedTimeline();
  const page = await timeline.loadRows({ search: '1' }, { first: 2 }, { summariesOnly: true });
  expect(page.orders.map((order) => order.id)).toEqual(['planned', 'o']);
  expect(batches).toEqual([]);
  await timeline.loadRows({ search: '1' }, { first: 2 });
  expect(batches).toEqual([['o']]);
  expect(timeline.isPartial()).toBe(true);
  timeline.invalidate(['unseen']);
  await timeline.loadRows({}, { first: 2 });
  expect(batches).toEqual([['o'], ['o']]);
  expect(timeline.isPartial()).toBe(false);
  timeline.invalidate(null);
  expect(timeline.isPartial()).toBe(true);
  expect(timeline.loadedJobIds.size).toBe(0);
  await timeline.loadRows({}, { first: 2 });
  expect(batches).toEqual([['o'], ['o'], ['o']]);
});

it('drops an obsolete page before requesting jobs after a newer event', async () => {
  const { timeline, batches } = savedTimeline();
  const old = timeline.loadRows({}, { first: 2 });
  timeline.invalidate(null);
  const current = timeline.loadRows({}, { first: 2 });
  await expect(old).rejects.toThrow('Superseded order page.');
  expect((await current).orders[1]?.jobOrders[0]?.id).toBe('j');
  expect(batches).toEqual([['o']]);
});

it('refreshes my reservation at expiry even after a transfer with no draft moves', async () => {
  const { timeline, batches, job } = savedTimeline();
  const page = await timeline.loadRows({}, { first: 2 });
  expect(batches).toEqual([['o']]);
  expect(page.orders.map((order) => order.jobOrders.map((job) => job.id))).toEqual([[], ['j']]);
  expect(timeline.reservations.get(job.id)).toBe(Date.parse(job.softLock.expiresAt));
});

it('retains the exact reservation seen on the timeline for transfer', async () => {
  const { timeline, job } = savedTimeline();
  job.softLock.mine = false;
  job.softLock.holderId = 'other';
  const page = await timeline.loadRows({}, { first: 2 });
  expect(page.orders[1]?.jobOrders[0]).toMatchObject({
    holderId: 'other',
    holderName: 'Planner A',
    takenAt: '2029-12-31T23:45:00Z',
    reservationId: 'reservation',
  });
});

it('#1158 keeps the hard lock and operation version separate from the job version', async () => {
  const { timeline, job } = savedTimeline();
  job.operation.isLocked = true;
  const page = await timeline.loadRows({}, { first: 2 });
  expect(page.orders[1]?.operations[0]).toMatchObject({ id: 'op', isLocked: true, version: 7 });
});

it('keeps the saved machine duration and rates after a plant factor change', () => {
  const job = savedJob();
  const { row, step } = releasedJob(
    job as Parameters<typeof releasedJob>[0],
    { planningFactorSource: 'factor', planningFactor: 0.5 } as Parameters<typeof releasedJob>[1],
    new Map([['m', { code: 'M' }]]) as Parameters<typeof releasedJob>[2],
  );
  expect(row).toMatchObject({
    reservedByMe: true,
    plannedSetupS: 12,
    plannedRunS: 150,
    rates: {
      cycleSeconds: 15,
      planningFactor: 1,
      cycleTimeEntry: { value: 240, unit: 'PIECES_PER_HOUR' },
    },
  });
  expect(step.rates.cycleSeconds).toBe(60);
  expect(row.holderId).toBeUndefined();
});
