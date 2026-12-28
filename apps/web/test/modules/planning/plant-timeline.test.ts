// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { PlanningRefusal } from '../../../src/modules/planning/planning-preview.ts';
import { plantTimeline, releasedJob } from '../../../src/modules/planning/plant-timeline.ts';

function savedJob() {
  return {
    softLock: {
      mine: true,
      holderId: 'self',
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
    cycleTimeEntry: { value: 60, unit: 'SECOND' },
    operation: {
      id: 'op',
      quantity: '10',
      piecesPerCycle: '1',
      cyclesPerPiece: '1',
      sendAheadQuantity: '0',
    },
    plannedSetupS: 12,
    plannedRunS: 150,
    frozenRates: {
      cycleTimeEntry: { value: 240, unit: 'PIECES_PER_HOUR' },
      cycleSeconds: 15,
      piecesPerCycle: '1',
      cyclesPerPiece: '1',
      planningFactor: 1,
      retoolSeconds: 10,
      fixedSeconds: 2,
    },
  };
}

function savedTimeline(overflow = false, plantPermissions: string[] = []) {
  const job = savedJob();
  job.softLock.expiresAt = new Date(Date.now() + 60000).toISOString();
  const node = {
    order: { id: 'o', number: '1', status: 'released', quantity: '10', deadlineDate: null },
  };
  const batches: string[][] = [];
  const limits: number[] = [];
  const selections: { showArticle?: boolean; showAssignments?: boolean }[] = [];
  const client = {
    query: async ({
      variables,
    }: {
      variables?: {
        orderIds?: string[];
        jobLimit?: number;
        first?: number;
        showArticle?: boolean;
        showAssignments?: boolean;
      };
    }) => {
      if (variables?.first || variables?.orderIds) selections.push(variables);
      if (variables?.jobLimit) {
        limits.push(variables.jobLimit);
        if (overflow && variables.jobLimit < 1000)
          throw new PlanningRefusal('planning.board.range_too_large');
      }
      if (variables?.orderIds) batches.push(variables.orderIds);
      return {
        data: {
          coreEquipmentList: {
            edges: [{ node: { id: 'm', code: 'M', group: { id: 'g', code: 'G' } } }],
            pageInfo: {},
          },
          planningGanttRows: {
            edges: [
              { node: { order: { ...node.order, id: 'planned', status: 'planned' } } },
              { node },
            ],
            pageInfo: {},
            totalCount: 2,
          },
          planningGanttJobs: [job],
          planningBoard: [
            {
              ...job,
              operation: undefined,
              productionOrderOperationId: 'op',
              setupStartAt: '2030-01-01T08:00:00Z',
              runStartAt: '2030-01-01T08:00:12Z',
              endAt: '2030-01-01T08:02:42Z',
            },
          ],
        },
      };
    },
  };
  const data = {
    coreViewer: { plantPermissions },
    coreCalendars: [{ id: 'c', isDefault: true, timeZone: 'UTC', versions: [] }],
    planningTimelineSettings: { deadlineRule: 'startOfDay', leadTimeBasis: 'elapsed' },
  };
  const timeline = plantTimeline(
    client as unknown as Parameters<typeof plantTimeline>[0],
    'plant',
    data as unknown as Parameters<typeof plantTimeline>[2],
  );
  return { timeline, batches, job, limits, selections };
}

it.each([
  { permissions: ['core.routing:read'], article: false, assignments: false },
  { permissions: ['core.equipment:read', 'core.article:read'], article: true, assignments: false },
  { permissions: ['core.equipment:read', 'core.routing:read'], article: false, assignments: true },
])(
  'requests only permitted timeline details for $permissions',
  async ({ permissions, article, assignments }) => {
    const { timeline, selections } = savedTimeline(false, permissions);
    const page = await timeline.loadRows({}, { first: 20 });
    expect(selections).toMatchObject([{ showArticle: article }, { showAssignments: assignments }]);
    expect(page.orders[1]?.jobOrders[0]?.id).toBe('j');
    if (!article) expect(page.orders[1]?.article).toBe('Article unavailable');
  },
);

it('retries dense pages and chunks with higher bounds and reads the frozen placement', async () => {
  const { timeline, limits } = savedTimeline(true);
  await timeline.loadRows({}, { first: 20 });
  const chunk = await timeline.loadChunk('2030-01-01T00:00:00Z', '2030-01-02T00:00:00Z', {});
  expect(limits).toEqual([100, 2000, 250, 5000]);
  expect(chunk.jobOrders[0]).toMatchObject({
    operationId: 'op',
    rates: { cycleSeconds: 15 },
    plannedSetupS: 12,
    plannedRunS: 150,
  });
});

it('loads board filter matches without fetching released jobs twice', async () => {
  const { timeline, batches } = savedTimeline();
  const page = await timeline.loadRows({ search: '1' }, { first: 2 }, { summariesOnly: true });
  expect(page.orders.map((order) => order.id)).toEqual(['planned', 'o']);
  expect(batches).toEqual([]);
  await timeline.loadRows({ search: '1' }, { first: 2 });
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
    reservationId: 'reservation',
  });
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
