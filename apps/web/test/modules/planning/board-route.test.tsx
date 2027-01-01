// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';
import { findDetails, planningHref, plant, renderPlanningAt } from './gantt-fixtures.tsx';

afterEach(cleanup);

describe('planning web module', () => {
  function firstCalendar(clock: { timeZone: string; productionDayStart: string } | null) {
    const permissions = [
      'planning.productionOrder:read',
      'core.calendar:read',
      'core.calendar:manage',
      'core.equipment:read',
    ];
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(permissions, []),
      TimelineFrame: () => ({
        ...viewer(permissions, []),
        planningBoardChanges: { cursor: 'frame' },
        corePlantClock: clock,
        coreCalendars: [],
        coreCalendarDeviations: [],
        planningTimelineSettings: { boardBlockFields: [], boardHoverFields: [] },
      }),
    });
    renderShellAt(planningHref('board', { source: 'plant' }), shellModules, { fetch });
    return seen;
  }

  it('E05-S15 the board leaves the clock and first Monday blank for a plant without a clock', async () => {
    firstCalendar(null);
    await screen.findByRole('button', { name: 'Save plant calendar' });
    for (const name of ['Time zone', 'Production day start', 'First Monday']) {
      const field = screen.getByLabelText<HTMLInputElement>(name);
      expect(field.required).toBe(true);
      expect(field.value).toBe('');
    }
  });

  it('E05-S15 the board omits the saved clock from the first calendar command', async () => {
    const user = userEvent.setup();
    const seen = firstCalendar({ timeZone: 'Europe/Stockholm', productionDayStart: '05:30' });
    await screen.findByText(/production day starts at 05:30 in Europe\/Stockholm/);
    expect(screen.queryByLabelText('Time zone')).toBeNull();
    expect(screen.queryByLabelText('Production day start')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save plant calendar' }));
    const input = await waitFor(() => {
      const command = seen.find(({ operationName }) => operationName === 'FirstCalendar');
      expect(command).toBeDefined();
      return command?.variables.input;
    });
    expect(input).not.toHaveProperty('timeZone');
    expect(input).not.toHaveProperty('productionDayStart');
  });

  function plantBoard(
    move?: string,
    {
      routing = true,
      locked = false,
      transfer,
    }: { routing?: boolean; locked?: boolean; transfer?: 'board' | 'gantt' } = {},
  ) {
    const orderId = '019a0000-0000-7000-8000-000000000002';
    const permissions = [
      'planning.productionOrder:read',
      'core.calendar:read',
      'core.equipment:read',
      ...(move ? ['planning.jobOrder:lock', 'planning.jobOrder:schedule'] : []),
      ...(move && routing ? ['core.routing:read'] : []),
      ...(transfer ? ['planning.jobOrder:breakLock'] : []),
    ];
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(permissions, []),
      TimelineFrame: () => ({
        ...viewer(permissions, []),
        planningBoardChanges: { cursor: 'frame' },
        corePlantClock: { timeZone: 'UTC', productionDayStart: '06:00' },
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
          edges: move ? [{ node: { id: move, productionOrderId: orderId } }] : [],
          pageInfo: {},
        },
      }),
      PlanningMyDraft: () => ({ planningMyDraft: { version: 1, changes: [], splits: [] } }),
      PlanningBreakSoftLock: () => ({
        planningBreakSoftLock: { version: 2, changes: [], splits: [] },
      }),
      [transfer === 'gantt' ? 'TimelineRows' : 'TimelineBoardRows']: () => ({
        planningGanttRows: {
          edges: [
            { node: { order: { id: orderId, number: '101', status: 'released', quantity: '10' } } },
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
            productionOrderId: orderId,
            softLock: transfer
              ? {
                  mine: false,
                  holderName: 'Planner A',
                  holderId: '019a0000-0000-7000-8000-000000000003',
                  reservationId: '019a0000-0000-7000-8000-000000000004',
                  takenAt: '2029-12-31T23:45:00Z',
                  expiresAt: '2030-01-01T00:45:00Z',
                }
              : null,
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
            ? { cursor: 'outside', changedJobOrderIds: ['j'], outsideProductionOrderIds: [orderId] }
            : { cursor: after, changedJobOrderIds: [], outsideProductionOrderIds: null },
      }),
    });
    let booted = false;
    renderShellAt(
      planningHref(transfer ?? 'board', {
        source: 'plant',
        from: '2030-01-07',
        zoom: 'week',
        ...(move && !transfer && { move }),
      }),
      shellModules,
      {
        fetch: async (url, init) => {
          if (!transfer || init?.body) return fetch(url, init);
          if (!booted) {
            booted = true;
            return fetch(url, init);
          }
          return Response.json({
            plant: {
              ...companies().coreCompanies[0]?.plants[0],
              timeZone: 'Europe/Stockholm',
              presentation: { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'spaceComma' },
            },
          });
        },
      },
    );
    return seen;
  }

  it.each(['board', 'gantt'] as const)(
    '#1402 %s refreshes an open transfer on reconnect without losing the target, reason or focus',
    async (transfer) => {
      const user = userEvent.setup();
      const seen = plantBoard('019a0000-0000-7000-8000-000000000001', { transfer });
      if (transfer === 'board') {
        (await screen.findByRole('gridcell', { name: /101\.10.*Planner A/ })).focus();
        await user.keyboard('{Shift>}{F10}{/Shift}');
      } else {
        await user.click(await screen.findByRole('button', { name: 'Actions for order 101' }));
      }
      await user.click(await screen.findByRole('menuitem', { name: 'Break soft lock' }));
      const dialog = await screen.findByRole('dialog', { name: 'Break soft lock on 101' });
      expect(dialog.textContent).toContain('Planner A since 2029-12-31 23:45 UTC');
      const reason = within(dialog).getByRole('textbox', { name: /Reason/ });
      await user.type(reason, 'Cover the night shift');
      window.dispatchEvent(new Event('online'));
      await waitFor(() =>
        expect(dialog.textContent).toContain('Planner A since 31.12.2029 11:45 pm UTC'),
      );
      expect(document.activeElement).toBe(reason);
      expect(within(dialog).getByDisplayValue('Cover the night shift')).toBe(reason);
      await user.click(within(dialog).getByRole('button', { name: 'Transfer reservation' }));
      await waitFor(() =>
        expect(
          seen.find((r) => r.operationName === 'PlanningBreakSoftLock')?.variables.input,
        ).toEqual({
          productionOrderId: '019a0000-0000-7000-8000-000000000002',
          expectedHolderId: '019a0000-0000-7000-8000-000000000003',
          expectedReservationId: '019a0000-0000-7000-8000-000000000004',
          version: 1,
          reason: 'Cover the night shift',
        }),
      );
    },
  );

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
