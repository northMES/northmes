// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { g1 } from '@northmes/planning-domain';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  chooseDetailsAction,
  findDetails,
  findGantt,
  renderGanttRoute,
  sourceOf,
} from './gantt-fixtures.tsx';

afterEach(() => {
  cleanup();
  window.localStorage.removeItem('northmes.planning.gantt.options');
});

function rowOf(gantt: HTMLElement, id: string): HTMLElement {
  const row = gantt.querySelector<HTMLElement>(`[data-row-id="${id}"]`);
  if (row === null) throw new Error(`No row ${id}`);
  return row;
}

/** What the polite live region says. */
function spoken(): string {
  return document.getElementById('announcer-polite')?.textContent ?? '';
}

/** The review step, once it has opened. */
async function findReview(): Promise<HTMLElement> {
  return screen.findByRole('dialog', { name: 'Combine into a run' });
}

/** One user per test, so a held Shift carries from the keyboard to the next click. */
type User = ReturnType<typeof userEvent.setup>;

/** Selects 1001 and 1005 with a click and a Shift+click. */
async function selectBoth(user: User, gantt: HTMLElement): Promise<void> {
  await user.click(within(rowOf(gantt, 'po-1001')).getByRole('rowheader'));
  await user.keyboard('{Shift>}');
  await user.click(within(rowOf(gantt, 'po-1005')).getByRole('rowheader'));
  await user.keyboard('{/Shift}');
}

describe('runs of orders of one article on the order Gantt (ADR 0083, plan 18 Runs)', () => {
  it('Shift+click selects a second order row, and the row menu offers Combine into a run for two orders of one article', async () => {
    const user = userEvent.setup();
    const router = renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();

    await selectBoth(user, gantt);

    expect(rowOf(gantt, 'po-1001').getAttribute('aria-selected')).toBe('true');
    expect(rowOf(gantt, 'po-1005').getAttribute('aria-selected')).toBe('true');
    expect(rowOf(gantt, 'po-1003').getAttribute('aria-selected')).toBe('false');
    expect(router.state.location.search).toMatchObject({ order: 'po-1001' });

    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    const menu = await screen.findByRole('menu', { name: 'Actions for order 1005' });
    const combine = within(menu).getByRole('menuitem', { name: 'Combine into a run' });
    expect(combine.getAttribute('aria-disabled')).toBeNull();
    await user.keyboard('{Escape}');
  });

  it('with one order selected the item is disabled and says which order to add; with two articles it says so', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02', order: 'po-1001' });
    const gantt = await findGantt();

    await user.click(
      within(rowOf(gantt, 'po-1001')).getByRole('button', { name: 'Actions for order 1001' }),
    );
    let menu = await screen.findByRole('menu', { name: 'Actions for order 1001' });
    expect(
      within(menu)
        .getByRole('menuitem', { name: 'Combine into a run' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(menu.textContent).toContain('Select another order of Bracket L');
    await user.keyboard('{Escape}');

    await user.keyboard('{Shift>}');
    await user.click(within(rowOf(gantt, 'po-1003')).getByRole('rowheader'));
    await user.keyboard('{/Shift}');
    await user.click(
      within(rowOf(gantt, 'po-1003')).getByRole('button', { name: 'Actions for order 1003' }),
    );
    menu = await screen.findByRole('menu', { name: 'Actions for order 1003' });
    expect(menu.textContent).toContain('The selected orders are of different articles');
    await user.keyboard('{Escape}');
  });

  it('GT10 the review step lists the orders, the saved retool, the deadline with the early warning, the span and the break; Combine draws the run above its orders', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));

    const review = await findReview();
    expect(within(review).getByRole('list', { name: 'Orders' }).textContent).toContain(
      '1001, 600 pcs, due Fri 6 Nov 15:00, from the ERP',
    );
    expect(within(review).getByRole('list', { name: 'Orders' }).textContent).toContain(
      '1005, 600 pcs, due Fri 13 Nov 15:00, NorthMES',
    );
    expect(within(review).getByRole('list', { name: 'Saved retools' }).textContent).toBe(
      '1005.10 follows 1001.10 on CNC 1, saves 30 min of retool',
    );
    expect(review.textContent).toContain('The run is due Fri 6 Nov 15:00, the deadline of 1001.');
    expect(review.textContent).toContain(
      '1005 is due Fri 13 Nov 15:00; the run is due 7 days earlier.',
    );
    expect(review.textContent).toContain(
      'Tue 3 Nov 11:30 to Mon 9 Nov 07:45, late by 2 days 16 h 45 min',
    );
    expect(within(review).getByRole('list', { name: 'Breaks' }).textContent).toBe(
      '1003.10 and 1005.10 overlap on the same machine (OVERLAP)',
    );

    await user.click(within(review).getByRole('button', { name: 'Combine' }));

    await waitFor(() => {
      expect(spoken()).toBe(
        'Run of Bracket L in your draft: 1001 and 1005, 2 rows moved, 1 retool saved. Not saved.',
      );
    });
    const run = rowOf(gantt, 'run:po-1001+po-1005');
    expect(run.getAttribute('aria-level')).toBe('1');
    expect(run.getAttribute('aria-expanded')).toBe('true');
    expect(within(run).getByRole('rowheader').textContent).toContain('Run of Bracket L');
    expect(within(run).getByRole('rowheader').textContent).toContain('late by 2 days 16 h 45 min');
    expect(
      within(run)
        .getByRole('gridcell', { name: /^Run of Bracket L, / })
        .getAttribute('aria-label'),
    ).toBe(
      'Run of Bracket L, 1001 and 1005, Tue 3 Nov 11:30 to Mon 9 Nov 07:45, late by 2 days 16 h 45 min',
    );
    expect(run.querySelector('[data-summary-bar][data-run]')).not.toBeNull();
    expect(rowOf(gantt, 'po-1001').getAttribute('aria-level')).toBe('2');
    expect(rowOf(gantt, 'po-1005').getAttribute('aria-level')).toBe('2');
    expect(within(rowOf(gantt, 'po-1005')).getByRole('rowheader').textContent).toContain(
      'early by 7 days',
    );
    // Under a run the tree is three levels: the run, its orders, their job orders.
    expect(rowOf(gantt, 'jo-1005-10').getAttribute('aria-level')).toBe('3');
    // The level 1 rows in the autoplan order: the run takes 1001's deadline and priority.
    expect(
      Array.from(gantt.querySelectorAll('[role="row"][aria-level="1"]')).map((row) =>
        row.getAttribute('data-row-id'),
      ),
    ).toEqual(['po-1003', 'po-1002', 'run:po-1001+po-1005', 'po-1004', 'po-1006']);

    const block = gantt.querySelector<HTMLElement>('[data-block="jo-1005-10"]');
    expect(block?.querySelector('[data-setup]')).toBeNull();
    expect(block?.getAttribute('aria-label')).toMatch(
      /2026-11-04 08:00( CET)? to 2026-11-04 13:45/,
    );
    expect(block?.getAttribute('aria-label')).toContain(
      'setup 0 min, retool saved by the run (30 min), run 5 h',
    );
    expect(block?.getAttribute('aria-label')).toContain('changed in your draft');
    expect(screen.getByRole('button', { name: 'My draft, 1 change' })).toBeTruthy();
  });

  it('#900 undo from the run row keeps focus in the grid for redo', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));
    await user.click(within(await findReview()).getByRole('button', { name: 'Combine' }));
    const run = await waitFor(() => rowOf(gantt, 'run:po-1001+po-1005'));
    run.focus();
    await user.keyboard('{Control>}z{/Control}');
    expect(rowOf(gantt, 'po-1001').getAttribute('aria-level')).toBe('1');
    await waitFor(() =>
      expect(document.activeElement).toBe(gantt.querySelector('[data-row-id][tabindex="0"]')),
    );
    await user.keyboard('{Control>}{Shift>}Z{/Shift}{/Control}');
    expect(rowOf(gantt, 'po-1001').getAttribute('aria-level')).toBe('2');
  });

  it('the run row and its summary bar draw a double start edge, which Tailwind has no side utility for', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));
    await user.click(within(await findReview()).getByRole('button', { name: 'Combine' }));
    const run = await waitFor(() => rowOf(gantt, 'run:po-1001+po-1005'));

    expect(getComputedStyle(run).borderInlineStartStyle).toBe('double');
    const bar = run.querySelector<HTMLElement>('[data-summary-bar][data-run]');
    expect(bar).not.toBeNull();
    expect(getComputedStyle(bar as HTMLElement).borderInlineStartStyle).toBe('double');
  });

  it('an order already in the run cannot join another: its menu says so and the item is disabled', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));
    await user.click(within(await findReview()).getByRole('button', { name: 'Combine' }));
    await waitFor(() => rowOf(gantt, 'run:po-1001+po-1005'));

    // 1001 stays the selected order; Shift+click adds 1005 again, as the reviewer's path does.
    await user.keyboard('{Shift>}');
    await user.click(within(rowOf(gantt, 'po-1005')).getByRole('rowheader'));
    await user.keyboard('{/Shift}');
    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    const menu = await screen.findByRole('menu', { name: 'Actions for order 1005' });
    expect(
      within(menu)
        .getByRole('menuitem', { name: 'Combine into a run' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(menu.textContent).toContain(
      'Order 1001 is already in the run of Bracket L; split it first',
    );
    await user.keyboard('{Escape}');
  });

  it('the review step words a stop for the planner: a row inside the frozen window keeps its place', async () => {
    const user = userEvent.setup();
    // The window Mon 9 Nov 05:00 to 13:00 holds the committed 1005.10, which therefore stays.
    const frozen = g1Snapshot({
      ...g1,
      now: { instant: '2026-11-09T04:00:00Z', plantLocal: '2026-11-09T05:00:00' },
      fence: { instant: '2026-11-09T12:00:00Z', plantLocal: '2026-11-09T13:00:00' },
    });
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, sourceOf(frozen));
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1005')).getByRole('button', { name: 'Actions for order 1005' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));

    const review = await findReview();
    expect(within(review).getByRole('list', { name: 'Breaks' }).textContent).toBe(
      '1005.10 lies inside the frozen window and keeps its place',
    );
    expect(review.textContent).not.toContain('frozenWindow');
    await user.click(within(review).getByRole('button', { name: 'Cancel' }));
  });

  it('GT10 the My draft drawer lists the run as one change with Split run, which removes the run and its moves', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1001')).getByRole('button', { name: 'Actions for order 1001' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));
    await user.click(within(await findReview()).getByRole('button', { name: 'Combine' }));
    await screen.findByRole('button', { name: 'My draft, 1 change' });

    await user.click(screen.getByRole('button', { name: 'My draft, 1 change' }));
    const drawer = await screen.findByRole('dialog', { name: 'My draft, 1 change' });
    const runs = within(drawer).getByRole('list', { name: 'Runs' });
    expect(runs.textContent).toContain(
      'Run of Bracket L: 1001 and 1005, 2 rows moved, 1 retool saved',
    );
    expect(within(drawer).queryByRole('list', { name: 'Changes' })).toBeNull();
    expect(
      within(drawer).getByRole('list', { name: '1 conflict in your draft' }).textContent,
    ).toContain('1003.10 and 1005.10 overlap on the same machine');

    await user.click(within(runs).getByRole('button', { name: 'Split run' }));

    await waitFor(() => {
      expect(spoken()).toBe('Run of Bracket L split; 1001 and 1005 are separate orders again.');
    });
    expect(gantt.querySelector('[data-row-id="run:po-1001+po-1005"]')).toBeNull();
    expect(rowOf(gantt, 'po-1005').getAttribute('aria-level')).toBe('1');
    expect(within(drawer).getByRole('heading', { level: 2 }).textContent).toBe('My draft');
    await user.keyboard('{Escape}');
    // The split is still reversible, so My draft keeps its place in the bar (ADR 0097).
    const reopen = await screen.findByRole('button', { name: 'My draft, 0 changes' });
    await waitFor(() => expect(document.activeElement).toBe(reopen));
    await user.click(reopen);
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(rowOf(gantt, 'po-1005').getAttribute('aria-level')).toBe('2');
    expect(screen.getByRole('list', { name: 'Runs' }).textContent).toContain('1 retool saved');
  });

  it('Space selects the focused order row, Shift+Space adds one, and Shift+F10 opens its menu; Details offers Combine into a run', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    rowOf(gantt, 'po-1001').focus();
    await user.keyboard(' ');
    expect(rowOf(gantt, 'po-1001').getAttribute('aria-selected')).toBe('true');
    rowOf(gantt, 'po-1005').focus();
    await user.keyboard('{Shift>} {/Shift}');
    expect(rowOf(gantt, 'po-1001').getAttribute('aria-selected')).toBe('true');
    expect(rowOf(gantt, 'po-1005').getAttribute('aria-selected')).toBe('true');

    await user.keyboard('{Shift>}{F10}{/Shift}');
    const menu = await screen.findByRole('menu', { name: 'Actions for order 1005' });
    expect(within(menu).getByRole('menuitem', { name: 'Combine into a run' })).toBeTruthy();
    await user.keyboard('{Escape}');

    rowOf(gantt, 'po-1005').focus();
    await user.keyboard('{Enter}');
    const details = await findDetails();
    await chooseDetailsAction(details, 'Combine into a run');
    expect(await findReview()).toBeTruthy();
    await user.click(within(await findReview()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Combine into a run' })).toBeNull();
    });
  });

  it('the run row has Details with Split run and a menu with Split run', async () => {
    const user = userEvent.setup();
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await selectBoth(user, gantt);
    await user.click(
      within(rowOf(gantt, 'po-1001')).getByRole('button', { name: 'Actions for order 1001' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Combine into a run' }));
    await user.click(within(await findReview()).getByRole('button', { name: 'Combine' }));
    const run = await waitFor(() => rowOf(gantt, 'run:po-1001+po-1005'));

    await user.click(within(run).getByRole('button', { name: 'Actions for the run of Bracket L' }));
    const menu = await screen.findByRole('menu', { name: 'Actions for the run of Bracket L' });
    expect(within(menu).getByRole('menuitem', { name: 'Split run' })).toBeTruthy();
    await user.keyboard('{Escape}');

    run.focus();
    await user.keyboard('{Enter}');
    const details = await findDetails();
    expect(within(details).getByRole('heading', { level: 2 }).textContent).toBe('Run of Bracket L');
    expect(details.textContent).toContain(
      '1005.10 follows 1001.10 on CNC 1, saves 30 min of retool',
    );
    await chooseDetailsAction(details, 'Split run');
    await waitFor(() => {
      expect(gantt.querySelector('[data-row-id="run:po-1001+po-1005"]')).toBeNull();
    });
  });
});
