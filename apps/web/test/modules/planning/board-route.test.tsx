// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';
import { planningHref, plant, renderPlanningAt } from './gantt-fixtures.tsx';

afterEach(cleanup);

describe('planning web module', () => {
  it('#97 polls past an outside change on a loaded plant board without rereading chunks or unplaced jobs', async () => {
    const permissions = [
      'planning.productionOrder:read',
      'core.calendar:read',
      'core.equipment:read',
    ];
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(permissions, []),
      TimelineFrame: () => ({
        ...viewer(permissions, []),
        planningBoardChanges: { cursor: 'frame' },
        coreCalendarDeviations: [],
        coreCalendars: [
          {
            id: 'c',
            name: 'Plant',
            isDefault: true,
            timeZone: 'UTC',
            productionDayStart: '06:00',
            versions: [],
          },
        ],
        planningTimelineSettings: {
          deadlineRule: 'startOfDay',
          leadTimeBasis: 'elapsed',
          boardBlockFields: [],
          boardHoverFields: [],
        },
      }),
      TimelineMachines: () => ({
        coreEquipmentList: {
          edges: [
            {
              node: {
                id: 'm',
                code: 'M',
                name: 'Saw',
                isPlannable: true,
                group: { id: 'g', code: 'G', name: 'Saws' },
              },
            },
          ],
          pageInfo: {},
        },
      }),
      TimelineChunk: () => ({ planningBoard: [] }),
      TimelineUnplaced: () => ({ planningUnplacedJobOrders: { edges: [], pageInfo: {} } }),
      PlanningBoardChanges: ({ after, from, to }) => ({
        planningBoardChanges:
          from && to && after === 'frame'
            ? { cursor: 'outside', changedJobOrderIds: ['j'], outsideProductionOrderIds: ['o'] }
            : { cursor: after, changedJobOrderIds: [], outsideProductionOrderIds: null },
      }),
    });
    renderShellAt(
      planningHref('board', { source: 'plant', from: '2030-01-07', zoom: 'week' }),
      shellModules,
      { fetch },
    );
    await waitFor(() => expect(seen.some((r) => r.variables.after === 'outside')).toBe(true), {
      timeout: 4000,
    });
    const poll = seen.findIndex(
      (r) => r.operationName === 'PlanningBoardChanges' && r.variables.from,
    );
    const reads = seen.filter((r) =>
      ['TimelineChunk', 'TimelineUnplaced'].includes(r.operationName),
    );
    expect(reads.some((r) => r.operationName === 'TimelineChunk')).toBe(true);
    expect(reads.some((r) => r.operationName === 'TimelineUnplaced')).toBe(true);
    expect(reads.every((r) => seen.indexOf(r) < poll)).toBe(true);
    const chunks = reads.filter((r) => r.operationName === 'TimelineChunk');
    expect(seen[poll]?.variables).toMatchObject({
      from: chunks
        .map((r) => r.variables.from)
        .sort()
        .at(0),
      to: chunks
        .map((r) => r.variables.to)
        .sort()
        .at(-1),
    });
  });

  it("E02-S05 a plant's planningLinks.board href opens the planning board", async () => {
    renderPlanningAt(planningLinks.board({ plant }).href);

    expect(await screen.findByRole('heading', { level: 1, name: 'Planning board' })).toBeTruthy();
  });

  it("E02-S05 a plant's planningLinks.release href opens Release orders", async () => {
    renderPlanningAt(planningLinks.release({ plant }).href);

    expect(await screen.findByRole('heading', { level: 1, name: 'Release orders' })).toBeTruthy();
  });
});
