// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createG1BoardFieldsStore } from '../../../src/modules/planning/board-fields-store.ts';
import type { GanttDataSource } from '../../../src/modules/planning/gantt-data.ts';
import { g1DataSource } from '../../../src/modules/planning/gantt-data.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  detailsOpen,
  findDetails,
  planningHref,
  plant,
  renderGanttRoute,
  renderWithBoardFormats,
  sourceOf,
} from './gantt-fixtures.tsx';

afterEach(cleanup);

/** The board grid, once it has loaded: while it loads, the grid's skeleton is busy. */
async function findBoard(): Promise<HTMLElement> {
  return waitFor(() => {
    // Hidden too: Details, a modal drawer, keeps the board behind it inert while it is open.
    const board = screen.getByRole('grid', { name: /board/, hidden: true });
    if (board.getAttribute('aria-busy') === 'true') throw new Error('The board is loading');
    return board;
  });
}

/** The machine row whose row header names the machine. */
function machineRow(board: HTMLElement, machine: string): HTMLElement {
  const header = within(board).getByRole('rowheader', { name: machine });
  const row = header.closest<HTMLElement>('[role="row"]');
  if (row === null) throw new Error(`No row holds the row header ${machine}`);
  return row;
}

/**
 * A name matcher for a cell whose name joins nested spans, such as the article and its hidden
 * comma: happy-dom has no layout, so it reads every span as a block and puts a space around it,
 * where a browser joins inline spans without one.
 */
function named(text: string): (name: string) => boolean {
  return (name) =>
    name.replaceAll(' CET', '').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim() === text;
}

/** The job numbers of a row's job order cells, in DOM order. */
function jobNumbers(row: HTMLElement): string[] {
  return within(row)
    .getAllByRole('gridcell')
    .map((cell) => cell.getAttribute('data-job-order') ?? '');
}

/** G1 with one job order moved to a machine and a span, and with other changes to it. */
function withJobOrder(
  snapshot: ReturnType<typeof g1Snapshot>,
  job: string,
  change: {
    readonly equipment?: string;
    readonly fromMs?: number;
    readonly toMs?: number;
    readonly held?: boolean;
    readonly holderId?: string;
    readonly holderName?: string;
    readonly reservedByMe?: boolean;
    readonly quantityText?: string;
  },
): ReturnType<typeof g1Snapshot> {
  return {
    ...snapshot,
    productionOrders: snapshot.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((row) => {
        if (row.displayNumber !== job || row.placement === undefined) return row;
        const setupStartMs = change.fromMs ?? row.placement.setupStartMs;
        const endMs = change.toMs ?? row.placement.endMs;
        return {
          ...row,
          ...(change.equipment !== undefined && { equipment: change.equipment }),
          ...(change.held !== undefined && { held: change.held }),
          ...(change.holderId && { holderId: change.holderId }),
          ...(change.holderName && { holderName: change.holderName }),
          ...(change.reservedByMe && { reservedByMe: true }),
          ...(change.quantityText && {
            quantityText: change.quantityText,
            quantity: Number(change.quantityText),
          }),
          placement: {
            setupStartMs,
            runStartMs: setupStartMs,
            endMs,
            segments: [{ fromMs: setupStartMs, toMs: endMs }],
          },
        };
      }),
    })),
  };
}

/** The IN27 board: 1002.10 on CNC 1 right after 1003.10, so at 4 weeks the two share a cluster. */
function clusterSnapshot(change: { readonly held?: boolean } = {}) {
  return withJobOrder(g1Snapshot(), '1002.10', {
    equipment: 'CNC1',
    fromMs: Date.UTC(2026, 10, 4, 11, 45),
    toMs: Date.UTC(2026, 10, 4, 15, 15),
    ...change,
  });
}

describe('the planning board (plan 07, Planning board in release 1; design D3)', () => {
  it('BO1 shows the machines of G1 grouped by equipment group, each with its job orders in time order', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();

    // The grid names the span in view, which starts at Mon 2 Nov (ADR 0089).
    expect(board.getAttribute('aria-label')).toMatch(/^plant-a board, W45, Mon 2 Nov to /);
    expect(within(board).queryByRole('rowheader', { name: /^Not placed/ })).toBeNull();
    expect(board.getAttribute('aria-rowcount')).toBe('5');
    expect(machineRow(board, 'CNC 1').getAttribute('aria-rowindex')).toBe('3');
    expect(board.style.scrollPaddingTop).toBe('calc(3rem + 8px)');
    expect(
      within(board)
        .getByRole('button', { name: 'Collapse Machining' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      within(board)
        .getAllByRole('rowheader')
        .map((header) => header.textContent),
    ).toEqual(expect.arrayContaining(['CNC 1', 'CNC 2', 'Mill 1']));
    expect(jobNumbers(machineRow(board, 'CNC 1'))).toEqual(['1001.10', '1003.10', '1004.10']);
    expect(jobNumbers(machineRow(board, 'CNC 2'))).toEqual(['1001.20', '1002.10']);
    expect(jobNumbers(machineRow(board, 'Mill 1'))).toEqual(['1003.20', '1004.20', '1006.10']);
    expect(
      within(machineRow(board, 'CNC 1')).getByRole('gridcell', {
        name: named('1001.10 Bracket L, 600 pcs, CNC 1, 2026-11-03 11:30 to 2026-11-04 08:00'),
      }),
    ).toBeTruthy();
  });

  it('TA10 keeps one Tab stop in the grid, which enters at the job order nearest now, and the arrow keys move along and between rows', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const cell = (job: string) =>
      board.querySelector<HTMLElement>(`[data-job-order="${job}"][role="gridcell"]`);

    // The grid has one Tab stop: the first job order of CNC 1, the one nearest now (Mon 09:40).
    expect(board.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(cell('1001.10')?.getAttribute('tabindex')).toBe('0');
    cell('1001.10')?.focus();

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cell('1003.10'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(cell('1004.10'));
    // Down goes to the job order of CNC 2 that runs at 1004.10's start, Thu 5 Nov 06:00.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(cell('1001.20'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(cell('1003.20'));
    // Home on Mill 1 reaches 1003.20 at Wed 12:45; Up meets 1001.20, which runs then, and Up
    // again 1003.10, which runs at 1001.20's start, Wed 09:00.
    await user.keyboard('{Home}{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(cell('1003.10'));
    // With no Not placed row, Up stops at the first machine.
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(cell('1003.10'));
    // The roving tabindex follows focus.
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0');
    expect(cell('1001.10')?.getAttribute('tabindex')).toBe('-1');
  });

  it('TA11 reaches the row headers and the group button from the first job order, and the group button collapses its machines', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    board.querySelector<HTMLElement>('[data-job-order="1001.20"][role="gridcell"]')?.focus();

    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(within(board).getByRole('rowheader', { name: 'CNC 2' }));
    await user.keyboard('{ArrowUp}{ArrowUp}');
    const toggle = within(board).getByRole('button', { name: 'Collapse Machining' });
    expect(document.activeElement).toBe(toggle);

    await user.keyboard('{Enter}');
    expect(within(board).queryByRole('rowheader', { name: 'CNC 1' })).toBeNull();
    expect(
      within(board).getByRole('button', { name: 'Expand Machining' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(document.activeElement).toBe(
      within(board).getByRole('button', { name: 'Expand Machining' }),
    );
    await user.keyboard(' ');
    expect(within(board).getByRole('rowheader', { name: 'CNC 1' })).toBeTruthy();
    await user.keyboard('{ArrowDown}{ArrowRight}');
    expect(document.activeElement?.getAttribute('data-job-order')).toBe('1001.10');
  });

  it("BO1 shades each machine's closed time from its own calendar, so a machine deviation shades only its row", async () => {
    const g1 = g1Snapshot();
    // Mill 1 does not work on Mon 2 Nov; the other machines keep the plant calendar.
    const snapshot = {
      ...g1,
      calendar: {
        ...g1.calendar,
        deviations: [
          {
            kind: 'nonWorking' as const,
            startsLocal: '2026-11-02T06:00',
            endsLocal: '2026-11-02T15:00',
            equipment: ['MILL1'],
            reason: 'Planned maintenance',
          },
          {
            kind: 'nonWorking' as const,
            startsLocal: '2026-11-02T10:00',
            endsLocal: '2026-11-02T12:00',
            reason: 'Plant inspection',
          },
        ],
      },
    };
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, sourceOf(snapshot), 'board');
    const board = await findBoard();
    // The closed time that holds Mon 2 Nov 04:00 ends where each machine opens again.
    const closedEnd = (machine: string) => {
      const at = Date.parse('2026-11-02T03:00:00Z');
      const shading = Array.from(
        machineRow(board, machine).querySelectorAll<HTMLElement>('[data-shading]'),
      ).find(
        (each) =>
          Number(each.getAttribute('data-from-ms')) <= at &&
          Number(each.getAttribute('data-to-ms')) > at,
      );
      return new Date(Number(shading?.getAttribute('data-to-ms'))).toISOString();
    };

    expect(closedEnd('CNC 1')).toBe('2026-11-02T05:00:00.000Z');
    expect(closedEnd('Mill 1')).toBe('2026-11-03T05:00:00.000Z');
    const maintenance = within(machineRow(board, 'Mill 1')).getByLabelText(/Planned maintenance/);
    expect(maintenance.getAttribute('aria-label')).toContain('Plant inspection');
    expect(maintenance.querySelector('svg')).not.toBeNull();
    expect(within(machineRow(board, 'CNC 1')).queryByLabelText(/Planned maintenance/)).toBeNull();
    await userEvent.setup().hover(maintenance);
    expect((await screen.findByRole('tooltip')).textContent).toContain('Planned maintenance');
  });

  it('DR18 gives each machine without job orders in the range one cell that says so', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-16' }, undefined, 'board');
    const board = await findBoard();

    for (const machine of ['CNC 1', 'CNC 2', 'Mill 1']) {
      expect(
        within(machineRow(board, machine)).getByRole('gridcell', { name: 'No jobs in this range' }),
      ).toBeTruthy();
    }
  });

  it('BO1 lists the job orders without a place as chips in the pinned Not placed row', async () => {
    const g1 = g1Snapshot();
    const snapshot = {
      ...g1,
      productionOrders: g1.productionOrders.map((order) =>
        order.number !== '1005'
          ? order
          : {
              ...order,
              jobOrders: order.jobOrders.map((row) => {
                if (row.displayNumber !== '1005.20') return row;
                const { placement: _, equipment: __, ...unplaced } = row;
                return unplaced;
              }),
            },
      ),
    };
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, sourceOf(snapshot), 'board');
    const board = await findBoard();
    const notPlaced = within(board).getByRole('rowheader', {
      name: named('Not placed, 1 job order'),
    });
    const row = notPlaced.closest<HTMLElement>('[role="row"]') as HTMLElement;

    expect(row.getAttribute('aria-rowindex')).toBe('2');
    expect(within(row).queryByRole('button', { name: /unplaced job/ })).toBeNull();
    expect(board.getAttribute('aria-rowcount')).toBe('6');
    expect(machineRow(board, 'CNC 1').getAttribute('aria-rowindex')).toBe('4');
    const chip = within(row).getByRole('gridcell', {
      name: named('1005.20 Bracket L, 600 pcs, not placed'),
    });
    const first = within(machineRow(board, 'CNC 1')).getByRole('gridcell', { name: /^1001\.10/ });
    first.focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(chip);
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(first);
  });

  it('BO1 opens at the week of now with the defaults out of the URL, and Alt+Page Down replaces from', async () => {
    const user = userEvent.setup();
    const router = renderGanttRoute({}, undefined, 'board');
    const board = await findBoard();

    // The grid names the span in view, which starts at Mon 2 Nov (ADR 0089).
    expect(board.getAttribute('aria-label')).toMatch(/^plant-a board, W45, Mon 2 Nov to /);
    expect(screen.getByRole('heading', { level: 1, name: 'Planning board' })).toBeTruthy();
    expect(screen.getByText('Showing fixture G1.')).toBeTruthy();
    expect(screen.getByText('ERP data as of Mon 2 Nov 06:40')).toBeTruthy();
    expect(router.state.location.search).toEqual({});

    // Alt+Page Down shows the view one viewport width on, and its start goes to the URL.
    (board.querySelector('[data-board-focus][tabindex="0"]') as HTMLElement).focus();
    await user.keyboard('{Alt>}{PageDown}{/Alt}');
    await waitFor(() => expect(router.state.location.search.from).toMatch(/^2026-11-0[3-6]T/));
    expect(Object.keys(router.state.location.search)).toEqual(['from']);
    await waitFor(() =>
      expect(board.getAttribute('aria-label')).not.toMatch(/^plant-a board, W45, Mon 2 Nov/),
    );
  });

  it('BO12 draws the states of G1 in shape and in the name: a locked job order and the late ones', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const block = (job: string) =>
      board.querySelector<HTMLElement>(`[role="gridcell"][data-job-order="${job}"]`) as HTMLElement;

    expect(block('1002.10').getAttribute('data-states')).toBe('locked');
    expect(
      within(board).getByRole('gridcell', {
        name: named(
          '1002.10 Housing P, 420 pcs, CNC 2, 2026-11-05 11:30 to 2026-11-05 15:00, locked',
        ),
      }),
    ).toBe(block('1002.10'));
    expect(block('1003.20').getAttribute('data-states')).toBe('late');
    expect(
      within(board).getByRole('gridcell', {
        name: named(
          '1003.20 Gear blank 32, 600 pcs, Mill 1, 2026-11-04 12:45 to 2026-11-05 06:15, late by 15 h 15 min',
        ),
      }),
    ).toBe(block('1003.20'));
    expect(block('1001.10').getAttribute('data-states')).toBeNull();
  });

  it('#93 names my placed reservation in plant time without marking it held', async () => {
    const g1 = g1Snapshot();
    const snapshot = {
      ...g1,
      productionOrders: g1.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((row) =>
          row.displayNumber === '1001.20'
            ? { ...row, reservedByMe: true, takenAt: '2026-11-03T08:15:00Z' }
            : row,
        ),
      })),
    };
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, sourceOf(snapshot), 'board');
    const board = await findBoard();
    const job = within(board).getByRole('gridcell', {
      name: /1001\.20 .*You since 2026-11-03 09:15 CET/,
    });
    expect(job.querySelector('[data-marker="held"]')).toBeNull();
  });

  it('BO12 marks a held, a started and an overdue job order by icon, border and words', async () => {
    const g1 = g1Snapshot();
    const snapshot = {
      ...g1,
      // Tue 3 Nov 12:00 in plant time: 1001.10 should have started at 11:30.
      nowMs: Date.UTC(2026, 10, 3, 11),
      productionOrders: g1.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((row) =>
          row.displayNumber === '1001.20'
            ? { ...row, held: true }
            : row.displayNumber === '1004.10'
              ? { ...row, status: 'started' as const }
              : row,
        ),
      })),
    };
    renderWithBoardFormats(
      planningHref('board', { zoom: 'week', from: '2026-11-02' }),
      createG1BoardFieldsStore(),
      sourceOf(snapshot),
    );
    const board = await findBoard();
    const block = (job: string) =>
      board.querySelector<HTMLElement>(`[role="gridcell"][data-job-order="${job}"]`) as HTMLElement;

    expect(block('1001.20').getAttribute('data-states')).toBe('held');
    expect(block('1001.20').querySelector('[data-marker="held"]')).not.toBeNull();
    expect(block('1001.20').querySelector('[data-state-icon="held"]')).not.toBeNull();
    expect(
      within(board).getByRole('gridcell', {
        name: named(
          '1001.20 Bracket L, 600 pcs, CNC 2, 04.11.2026 9:00 am to 05.11.2026 10:45 am, being edited by another planner',
        ),
      }),
    ).toBe(block('1001.20'));
    expect(block('1004.10').getAttribute('data-states')).toBe('started');
    expect(block('1004.10').querySelector('[data-state-icon="started"]')).not.toBeNull();
    expect(
      within(board).getByRole('gridcell', {
        name: named(
          '1001.10 Bracket L, 600 pcs, CNC 1, 03.11.2026 11:30 am to 04.11.2026 8:00 am, overdue, planned 11:30 am, not started',
        ),
      }),
    ).toBe(block('1001.10'));
  });

  it('BO1 selects the order of a clicked job order: the URL names it and every job order of it is selected', async () => {
    const user = userEvent.setup();
    const router = renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const block = (job: string) =>
      board.querySelector<HTMLElement>(`[role="gridcell"][data-job-order="${job}"]`) as HTMLElement;

    await user.click(block('1001.10'));
    expect(router.state.location.search).toEqual({
      zoom: 16,
      from: '2026-11-02',
      order: 'po-1001',
    });
    expect(block('1001.10').getAttribute('aria-selected')).toBe('true');
    expect(block('1001.20').getAttribute('aria-selected')).toBe('true');
    expect(block('1001.20').querySelector('[data-selection-bar]')).not.toBeNull();
    expect(block('1003.10').getAttribute('aria-selected')).toBe('false');
    expect(block('1003.10').querySelector('[data-selection-bar]')).toBeNull();

    // A click only selects (#886): Details stays closed, and the next Escape clears the
    // selection (plan 07).
    expect(detailsOpen()).toBe(false);
    expect(document.activeElement).toBe(block('1001.10'));
    await user.keyboard('{Escape}');
    expect(router.state.location.search).toEqual({ zoom: 16, from: '2026-11-02' });
    expect(block('1001.10').getAttribute('aria-selected')).toBe('false');
    expect(document.activeElement).toBe(block('1001.10'));
  });

  it('TA8 enters the grid at the selected job order when the URL names an order', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02', order: 'po-1003' }, undefined, 'board');
    const board = await findBoard();

    expect(board.querySelector('[tabindex="0"]')?.getAttribute('data-job-order')).toBe('1003.10');
  });

  it.each([
    [{ held: true, holderId: 'planner-42', holderName: 'Planner A' }, 'Planner A'],
    [{ held: true, holderId: 'planner-42' }, 'Another planner'],
    [{ reservedByMe: true }, 'You'],
  ] as const)(
    'E08-S02 shows the reservation %j on focus even with no hover fields',
    async (lock, holder) => {
      const store = createG1BoardFieldsStore();
      store.save(plant, { hover: [] });
      const source = sourceOf(withJobOrder(g1Snapshot(), '1001.10', lock));
      renderGanttRoute({ zoom: 'day', from: '2026-11-03' }, source, 'board', store);
      const board = await findBoard();
      board.querySelector<HTMLElement>('[data-job-order="1001.10"]')?.focus();
      const card = await screen.findByRole('tooltip');
      expect(within(card).getByText('Soft lock').nextElementSibling?.textContent).toBe(holder);
      expect(card.querySelectorAll('dt')).toHaveLength(1);
    },
  );

  it('E08-S02 shows the selected CustomData on focus and in Details', async () => {
    const store = createG1BoardFieldsStore();
    store.save(plant, { hover: ['erp:DRAWING_REV', 'machine'] });
    renderGanttRoute({ zoom: 'day', from: '2026-11-03' }, undefined, 'board', store);
    const board = await findBoard();
    const block = board.querySelector<HTMLElement>('[data-job-order="1001.10"]');
    if (!block) throw new Error('Missing 1001.10');
    block.focus();
    const card = await screen.findByRole('tooltip');
    expect(Array.from(card.querySelectorAll('dt'), (term) => term.textContent)).toEqual([
      'DRAWING_REV',
      'Machine',
    ]);
    await userEvent.dblClick(block);
    expect(within(await findDetails()).getByText('DRAWING_REV')).toBeTruthy();
  });

  it('#89 keeps the exact job quantity in the block name, hover card and Details', async () => {
    const snapshot = withJobOrder(g1Snapshot(), '1001.10', {
      quantityText: '999999999999.999999',
    });
    const store = createG1BoardFieldsStore();
    store.save(plant, { block: ['quantity', 'runStart'], hover: ['quantity', 'orderDeadline'] });
    renderWithBoardFormats(
      planningHref('board', { zoom: 'day', from: '2026-11-03' }),
      store,
      sourceOf(snapshot),
    );
    const block = within(await findBoard()).getByRole('gridcell', {
      name: /^1001\.10 Bracket L\s*, 999,999,999,999\.999999 pcs, CNC 1, 03\.11\.2026 11:30 am( CET)? to 04\.11\.2026 8:00 am( CET)?, run start 03\.11\.2026 11:30 am/,
    });
    expect(block.textContent).toContain('run from 03.11.2026 11:30 am');
    block.focus();
    const card = within(await screen.findByRole('tooltip'));
    expect(card.getByText('999,999,999,999.999999 pcs')).toBeTruthy();
    expect(card.getByText(/^06\.11\.2026 3:00 pm( CET)?$/)).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    expect((await findDetails()).textContent).toContain('999,999,999,999.999999 pcs');
  });

  it('IN1 opens the hover card on hover and on focus with the job order, its states and its fields', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const block = (job: string) =>
      board.querySelector<HTMLElement>(`[role="gridcell"][data-job-order="${job}"]`) as HTMLElement;

    await user.hover(block('1003.20'));
    const card = await screen.findByRole('tooltip');
    expect(within(card).getByText('1003.20 Gear blank 32')).toBeTruthy();
    expect(within(card).getByText('Late by 15 h 15 min')).toBeTruthy();
    const field = (label: string) =>
      Array.from(card.querySelectorAll('dt')).find((term) => term.textContent === label)
        ?.nextElementSibling?.textContent;
    expect(field('Operation')).toBe('20, Mill');
    expect(field('Quantity')).toBe('600 pcs');
    expect(field('Setup start')).toMatch(/^2026-11-04 12:45( CET)?$/);
    expect(field('End')).toMatch(/^2026-11-05 06:15( CET)?$/);
    expect(field('Planned')).toBe('Setup 0 min, run 2 h 30 min');
    expect(field('Machine')).toBe('Mill 1');
    expect(field('Order deadline')).toMatch(/^2026-11-04 15:00( CET)?$/);
    expect(field('Status')).toBe('Planned');
    await user.unhover(block('1003.20'));
    // The pointer moves on over the page, which is what closes a hover card that the pointer could
    // still be heading for.
    await user.pointer({ target: document.body, coords: { x: 300, y: 300 } });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

    block('1002.10').focus();
    const focused = await screen.findByRole('tooltip');
    expect(within(focused).getByText('1002.10 Housing P')).toBeTruthy();
    expect(within(focused).getByText('Locked')).toBeTruthy();
  });

  it('IN27 merges job orders under 24 px wide into one cluster cell with its counts, and Enter opens its popover', async () => {
    const user = userEvent.setup();
    const g1 = g1Snapshot();
    // 1002.10 moves onto CNC 1 right after 1003.10, so at 4 weeks the two lie within one 24 px target.
    const snapshot = {
      ...g1,
      productionOrders: g1.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((row) => {
          if (row.displayNumber !== '1002.10' || row.placement === undefined) return row;
          const setupStartMs = Date.UTC(2026, 10, 4, 11, 45);
          const endMs = Date.UTC(2026, 10, 4, 15, 15);
          return {
            ...row,
            equipment: 'CNC1',
            placement: {
              setupStartMs,
              runStartMs: setupStartMs,
              endMs,
              segments: [{ fromMs: setupStartMs, toMs: endMs }],
            },
          };
        }),
      })),
    };
    renderGanttRoute({ zoom: '4weeks', from: '2026-11-02' }, sourceOf(snapshot), 'board');
    const board = await findBoard();
    const row = machineRow(board, 'CNC 1');
    const cluster = within(row).getByRole('gridcell', {
      // The move makes 1002.10 overlap 1003.10, which the analysis of the loaded plan finds.
      name: named('2 jobs, Wed 4 Nov 08:00 to Wed 4 Nov 16:15, 1 late, 1 locked, 1 in conflict'),
    });

    expect(within(row).getAllByRole('gridcell')).toHaveLength(4);
    expect(cluster.getAttribute('aria-haspopup')).toBe('dialog');
    expect(Number.parseFloat(cluster.style.width)).toBeGreaterThanOrEqual(24);
    // A narrow job order alone keeps its own cell, 24 px wide.
    const lone = row.querySelector<HTMLElement>('[data-job-order="1005.10"]') as HTMLElement;
    expect(Number.parseFloat(lone.style.width)).toBeGreaterThanOrEqual(24);

    cluster.focus();
    await user.keyboard('{Enter}');
    const popover = await screen.findByRole('dialog', {
      name: '2 jobs on CNC 1, Wed 4 Nov 08:00 to Wed 4 Nov 16:15',
    });
    expect(cluster.getAttribute('aria-expanded')).toBe('true');
    const rows = within(popover).getAllByRole('button', { name: /^100/ });
    expect(rows.map((button) => button.textContent)).toEqual([
      '1003.10 Gear blank 32',
      '1002.10 Housing P',
    ]);
    expect(document.activeElement).toBe(rows[0]);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(cluster);
  });

  it('#893 enters at the first machine when the range and Not placed are empty', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-16' }, undefined, 'board');
    const board = await findBoard();

    const stops = board.querySelectorAll('[tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect(stops[0]).toBe(
      within(machineRow(board, 'CNC 1')).getByRole('gridcell', { name: 'No jobs in this range' }),
    );
  });

  it('TA10 leaves the arrow keys with a modifier to the browser', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const first = board.querySelector<HTMLElement>('[role="gridcell"][data-job-order="1001.10"]');
    first?.focus();

    await user.keyboard('{Shift>}{ArrowRight}{/Shift}{Control>}{End}{/Control}');
    expect(document.activeElement).toBe(first);
  });

  it('ADR0089 a time chunk that fails to load shows its error band and Try again, and the board stays', async () => {
    const user = userEvent.setup();
    // The chunks from W47 on fail until the planner tries again.
    let failing = true;
    const failingLater: GanttDataSource = {
      ...g1DataSource,
      loadChunk: async (from, to, filter, options) => {
        if (failing && from >= '2026-11-15T23:00:00.000Z') {
          throw new Error('The plan server did not answer');
        }
        return g1DataSource.loadChunk(from, to, filter, options);
      },
    };
    renderGanttRoute({ zoom: 'week', from: '2026-11-16' }, failingLater, 'board');
    const board = await findBoard();

    await waitFor(() =>
      expect(
        board.querySelector('[data-chunk-band="failed"][data-chunk="2026-W47"]'),
      ).not.toBeNull(),
    );
    expect(document.querySelector('[data-chunk-status]')?.textContent).toContain(
      'The job orders of W47, Mon 16 Nov to Sun 22 Nov could not be loaded.',
    );

    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again: job orders' }));
    await waitFor(() => expect(board.querySelector('[data-chunk-band]')).toBeNull());
  });

  it('plan 07 one Escape closes the hover card, and the next clears the selection', async () => {
    const user = userEvent.setup();
    const router = renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const block = board.querySelector<HTMLElement>('[role="gridcell"][data-job-order="1003.20"]');
    block?.focus();
    await screen.findByRole('tooltip');
    await user.keyboard(' ');
    expect(router.state.location.search).toMatchObject({ order: 'po-1003' });

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(router.state.location.search).toMatchObject({ order: 'po-1003' });
    await user.keyboard('{Escape}');
    expect(router.state.location.search).toEqual({ zoom: 16, from: '2026-11-02' });
    expect(document.activeElement).toBe(block);
  });

  it('ADR0021 a cluster with a late and a held job order names the late before the held', async () => {
    renderGanttRoute(
      { zoom: '4weeks', from: '2026-11-02' },
      sourceOf(clusterSnapshot({ held: true })),
      'board',
    );
    const board = await findBoard();

    expect(
      within(machineRow(board, 'CNC 1')).getByRole('gridcell', {
        name: named(
          '2 jobs, Wed 4 Nov 08:00 to Wed 4 Nov 16:15, 1 late, 1 being edited by another planner, 1 locked, 1 in conflict',
        ),
      }),
    ).toBeTruthy();
  });

  it('IN27 keeps the full translated name and selection in a long cluster button label', async () => {
    const snapshot = clusterSnapshot();
    const text = 'Reinforced mounting bracket for the left side of the press assembly';
    renderGanttRoute(
      { zoom: '4weeks', from: '2026-11-02', order: 'po-1002' },
      sourceOf({
        ...snapshot,
        productionOrders: snapshot.productionOrders.map((order) =>
          order.id === 'po-1002'
            ? { ...order, article: 'AX-1', articleName: { text, locale: 'en-GB' } }
            : order,
        ),
      }),
      'board',
    );
    const board = await findBoard();
    const user = userEvent.setup();
    await findDetails();
    await user.keyboard('{Escape}');
    await user.click(within(board).getByRole('gridcell', { name: /^2 jobs/, selected: true }));
    const popover = await screen.findByRole('dialog', { name: /^2 jobs on CNC 1/ });
    const button = within(popover).getByRole('button', { name: `1002.10 AX-1 ${text} Selected` });
    expect(within(button).getByText(text).lang).toBe('en-GB');
  });

  it('IN27 a row of the cluster popover selects its order, closes the popover and marks the cluster, and opens Details', async () => {
    const user = userEvent.setup();
    const router = renderGanttRoute(
      { zoom: '4weeks', from: '2026-11-02' },
      sourceOf(clusterSnapshot()),
      'board',
    );
    const board = await findBoard();
    const cluster = board.querySelector<HTMLElement>(
      '[data-cluster="1003.10 1002.10"]',
    ) as HTMLElement;

    await user.click(cluster);
    const popover = await screen.findByRole('dialog', { name: /^2 jobs on CNC 1/ });
    await user.click(within(popover).getByRole('button', { name: '1002.10 Housing P' }));
    // The row opens its Details too, so the popover gives way to the Details drawer.
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /^2 jobs on CNC 1/ })).toBeNull(),
    );
    expect(router.state.location.search).toMatchObject({ order: 'po-1002' });
    expect(cluster.getAttribute('aria-selected')).toBe('true');
    expect(cluster.querySelector('[data-selection-bar]')).not.toBeNull();
    expect(board.querySelector('[tabindex="0"]')).toBe(cluster);
  });

  it('BO1 a Not placed chip selects its order by click or Enter and shows the selection', async () => {
    const user = userEvent.setup();
    const g1 = g1Snapshot();
    const snapshot = {
      ...g1,
      productionOrders: g1.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((row) => {
          if (row.displayNumber !== '1005.20') return row;
          const { placement: _, equipment: __, ...unplaced } = row;
          return unplaced;
        }),
      })),
    };
    const router = renderGanttRoute(
      { zoom: 'week', from: '2026-11-02' },
      sourceOf(snapshot),
      'board',
    );
    const board = await findBoard();
    const chip = board.querySelector<HTMLElement>(
      '[aria-rowindex="2"] [data-job-order="1005.20"]',
    ) as HTMLElement;

    chip.focus();
    await user.keyboard('{Enter}');
    expect(router.state.location.search).toMatchObject({ order: 'po-1005' });
    expect(chip.getAttribute('aria-selected')).toBe('true');
    expect(chip.querySelector('[data-selection-bar]')).not.toBeNull();
  });

  it('URL state a change of the selected order adds a history entry, so Back returns to the order before', async () => {
    const user = userEvent.setup();
    const router = renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, undefined, 'board');
    const board = await findBoard();
    const block = (job: string) =>
      board.querySelector<HTMLElement>(`[role="gridcell"][data-job-order="${job}"]`) as HTMLElement;

    await user.click(block('1001.10'));
    await user.click(block('1003.10'));
    expect(router.state.location.search).toMatchObject({ order: 'po-1003' });
    router.history.back();
    await waitFor(() => expect(router.state.location.search).toMatchObject({ order: 'po-1001' }));
  });

  it('plan 07 a hard-locked job order in the past is not overdue', async () => {
    const g1 = g1Snapshot();
    renderGanttRoute(
      { zoom: 'week', from: '2026-11-02' },
      sourceOf({ ...g1, nowMs: Date.UTC(2026, 10, 5, 12) }),
      'board',
    );
    const board = await findBoard();

    expect(
      board
        .querySelector('[role="gridcell"][data-job-order="1002.10"]')
        ?.getAttribute('data-states'),
    ).toBe('locked');
  });

  it('BO8 a wide job order after a narrow one keeps its own cell', async () => {
    const snapshot = withJobOrder(g1Snapshot(), '1004.10', {
      fromMs: Date.UTC(2026, 10, 4, 12),
      toMs: Date.UTC(2026, 10, 5, 13),
    });
    renderGanttRoute({ zoom: '4weeks', from: '2026-11-02' }, sourceOf(snapshot), 'board');
    const board = await findBoard();

    expect(jobNumbers(machineRow(board, 'CNC 1'))).toEqual([
      '1001.10',
      '1003.10',
      '1004.10',
      '1005.10',
    ]);
  });
  it('BO1 marks the board busy while a time chunk in its buffer loads, with its loading band, and not once it has loaded', async () => {
    // The chunks from W47 on wait until the test releases them.
    let release: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowLater: GanttDataSource = {
      ...g1DataSource,
      loadChunk: async (from, to, filter, options) => {
        if (from >= '2026-11-15T23:00:00.000Z') await waiting;
        return g1DataSource.loadChunk(from, to, filter, options);
      },
    };
    renderGanttRoute({ zoom: 'week', from: '2026-11-16' }, slowLater, 'board');
    // The grid is drawn once the rows have loaded, while the chunk still loads.
    await waitFor(() =>
      expect(document.querySelector('[role="grid"] [data-chunk-band="loading"]')).not.toBeNull(),
    );
    const board = screen.getByRole('grid', { name: /board/ });
    expect(board.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('[data-chunk-status]')?.textContent).toContain(
      'Loading the job orders of W47, Mon 16 Nov to Sun 22 Nov.',
    );

    release();
    await waitFor(() => expect(board.getAttribute('aria-busy')).toBeNull());
    expect(board.querySelector('[data-chunk-band]')).toBeNull();
  });

  // The D1 block text in pure black in both themes, and the group button's target height (WCAG
  // 2.5.8), are read from computed style in e2e/design-rules.spec.ts.

  it('BO1 lists a job order with a span but no machine in the Not placed row', async () => {
    const g1 = g1Snapshot();
    const snapshot = {
      ...g1,
      productionOrders: g1.productionOrders.map((order) => ({
        ...order,
        jobOrders: order.jobOrders.map((row) => {
          if (row.displayNumber !== '1001.20') return row;
          const { equipment: _, ...withoutMachine } = row;
          return withoutMachine;
        }),
      })),
    };
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, sourceOf(snapshot), 'board');
    const board = await findBoard();

    const notPlaced = within(board).getByRole('rowheader', {
      name: named('Not placed, 1 job order'),
    });
    const row = notPlaced.closest<HTMLElement>('[role="row"]') as HTMLElement;
    expect(
      within(row).getByRole('gridcell', { name: named('1001.20 Bracket L, 600 pcs, not placed') }),
    ).toBeTruthy();
    expect(jobNumbers(machineRow(board, 'CNC 2'))).toEqual(['1002.10']);
  });
});
