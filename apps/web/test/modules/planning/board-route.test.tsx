// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';
import { findDetails, planningHref, plant, renderPlanningAt } from './gantt-fixtures.tsx';

afterEach(cleanup);

describe('planning web module', () => {
  function plantBoard(move?: string, { routing = true, locked = false } = {}) {
    const permissions = [
      'planning.productionOrder:read',
      'core.calendar:read',
      'core.equipment:read',
      ...(move ? ['planning.jobOrder:lock', 'planning.jobOrder:schedule'] : []),
      ...(move && routing ? ['core.routing:read'] : []),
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
      TimelineUnplaced: () => ({
        planningUnplacedJobOrders: {
          edges: move ? [{ node: { id: move, productionOrderId: 'o' } }] : [],
          pageInfo: {},
        },
      }),
      PlanningMyDraft: () => ({ planningMyDraft: { version: 1, changes: [], splits: [] } }),
      TimelineBoardRows: () => ({
        planningGanttRows: {
          edges: [
            { node: { order: { id: 'o', number: '101', status: 'released', quantity: '10' } } },
          ],
          pageInfo: {},
          totalCount: 1,
        },
      }),
      TimelineJobs: ({ showAssignments }) => ({
        ...(showAssignments === true && { planningGanttAssignments: [] }),
        planningGanttJobs: [
          {
            id: move,
            productionOrderId: 'o',
            sourceOperationId: 'source',
            version: 1,
            name: 'Cut',
            sequence: 1,
            displayNumber: '101.10',
            status: 'planned',
            equipmentId: null,
            toolId: null,
            quantity: '10',
            cycleTime: 60,
            cycleTimeEntryValue: 60,
            cycleTimeEntryUnit: 'SECOND',
            operation: {
              id: 'op',
              version: 1,
              isLocked: locked,
              quantity: '10',
              piecesPerCycle: '1',
              cyclesPerPiece: '1',
              sendAheadQuantity: '0',
              fixedTimeS: 0,
              retoolTimeS: 0,
              leadTimeS: 0,
            },
          },
        ],
      }),
      PlanningBoardChanges: ({ after, from, to }) => ({
        planningBoardChanges:
          !move && from && to && after === 'frame'
            ? { cursor: 'outside', changedJobOrderIds: ['j'], outsideProductionOrderIds: ['o'] }
            : { cursor: after, changedJobOrderIds: [], outsideProductionOrderIds: null },
      }),
    });
    renderShellAt(
      planningHref('board', {
        source: 'plant',
        from: '2030-01-07',
        zoom: 'week',
        ...(move && { move }),
      }),
      shellModules,
      { fetch },
    );
    return seen;
  }

  it.each([
    { routing: true, locked: false, reason: 'No allowed machine at this plant.' },
    { routing: false, locked: false, reason: 'Machine is read-only in Details.' },
    { routing: false, locked: true, reason: 'Cannot move 101.10: locked.' },
  ])(
    '#1109 plant move link explains "$reason" in Details (routing read: $routing, locked: $locked)',
    async ({ routing, locked, reason }) => {
      plantBoard('019a0000-0000-7000-8000-000000000001', { routing, locked });
      const details = await findDetails();
      const machine = within(details).getByLabelText('Machine');
      expect(
        document.getElementById(machine.getAttribute('aria-describedby') ?? '')?.textContent,
      ).toBe(reason);
      expect(details.textContent).not.toContain('fixture G1');
      await waitFor(() =>
        expect(document.getElementById('announcer-polite')?.textContent).toBe(
          routing || locked ? reason : 'Machine assignments are unavailable.',
        ),
      );
    },
  );

  it('#97 polls past an outside change on a loaded plant board without rereading chunks or unplaced jobs', async () => {
    const seen = plantBoard();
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
