// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Temporal } from 'temporal-polyfill';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chooseDetailsAction,
  detailsOpen,
  findDetails,
  findGantt,
  planningHref,
  renderGanttRoute,
  renderWithBoardFormats,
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

describe('keyboard move mode on the order Gantt (plan 18, Tree grid semantics)', () => {
  it('keeps the move time visible when only the viewport height shrinks', async () => {
    renderWithBoardFormats(planningHref('gantt', { zoom: 'week', from: '2026-11-02' }));
    const gantt = await findGantt();
    rowOf(gantt, 'jo-1001-10').focus();
    await userEvent.keyboard('{ArrowRight}m{ArrowRight}');
    const label = gantt.querySelector<HTMLElement>('[data-drag-tooltip]');
    const block = gantt.querySelector<HTMLElement>('[data-move-mode="true"]');
    if (!label || !block) throw new Error('Expected a keyboard move preview');
    using _grid = vi
      .spyOn(gantt, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 200, 900, 360));
    using _block = vi
      .spyOn(block, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(400, 500, 60, 28));
    using _label = vi
      .spyOn(label, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(400, 0, 180, 24));
    using height = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
    window.dispatchEvent(new Event('scroll'));
    const bottom = () => Number.parseFloat(label.style.top) + 24;
    expect(bottom()).toBeGreaterThan(450);
    height.mockReturnValue(450);
    window.dispatchEvent(new Event('resize'));
    expect(bottom()).toBeLessThanOrEqual(450);
  });

  it('M enters move mode; Right steps a snap then forward to working time; Down steps the machine; Enter commits and keeps focus on the block', async () => {
    using _browser = vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('America/New_York');
    renderWithBoardFormats(planningHref('gantt', { zoom: 'week', from: '2026-11-02' }));
    const gantt = await findGantt();
    rowOf(gantt, 'jo-1001-10').focus();
    await userEvent.keyboard('{ArrowRight}');
    const block = document.activeElement as HTMLElement;
    expect(block.getAttribute('data-block')).toBe('jo-1001-10');

    await userEvent.keyboard('m');
    expect(block.getAttribute('data-move-mode')).toBe('true');
    // Tue 11:30 plus the Week step of 4 h is Tue 15:30, closed, so the preview lands at Wed 06:00.
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => {
      expect(
        gantt.querySelector('[data-move-preview="jo-1001-10"]')?.getAttribute('data-from-ms'),
      ).toBe(String(Date.UTC(2026, 10, 4, 5)));
    });
    const span = '04.11.2026 6:00 am CET to 04.11.2026 12:15 pm CET';
    expect(gantt.querySelector('[data-drag-tooltip]')?.textContent).toBe(`${span}, +1 row moves`);
    await waitFor(() => {
      expect(spoken()).toBe(`CNC 1, ${span}. 1 row moves with it. Not saved.`);
    });

    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => {
      expect(spoken()).toContain(`CNC 2, ${span}`);
    });

    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(spoken()).toBe(`1001.10 moved to CNC 2, ${span}. 1 row moves with it. Not saved.`);
    });
    expect(document.activeElement?.getAttribute('data-block')).toBe('jo-1001-10');
    expect(document.activeElement?.getAttribute('data-move-mode')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toContain('CNC 2');
    expect(screen.getByRole('button', { name: 'My draft, 2 changes' })).toBeTruthy();
  });

  it('Left steps back past the forward snap, so a row can move to an earlier shift', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    rowOf(gantt, 'jo-1001-10').focus();
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('m');
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => {
      expect(
        gantt.querySelector('[data-move-preview="jo-1001-10"]')?.getAttribute('data-from-ms'),
      ).toBe(String(Date.UTC(2026, 10, 4, 5)));
    });

    // Wed 06:00 less 4 h is Wed 02:00, which snaps forward to Wed 06:00 again; the step jumps
    // over the closed night to the last step before it closed: Tue 14:00.
    await userEvent.keyboard('{ArrowLeft}');

    await waitFor(() => {
      expect(
        gantt.querySelector('[data-move-preview="jo-1001-10"]')?.getAttribute('data-from-ms'),
      ).toBe(String(Date.UTC(2026, 10, 3, 13)));
    });
    await userEvent.keyboard('{Escape}');
  });

  it('Left on a row at its release keeps the preview there and announces nothing, so the next announcement is the step Right makes', async () => {
    // 1003.20 starts at its release Wed 12:45: no earlier start exists with cascade on, so one
    // Left leaves the preview where it is. A step is announced 300 ms after the preview changes,
    // so the proof of silence is positive: the announcements recorded from Left until Right's
    // step has been spoken hold Right's step alone.
    renderGanttRoute({ zoom: 'hours', from: '2026-11-04' });
    const gantt = await findGantt();
    rowOf(gantt, 'jo-1003-20').focus();
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('m');
    const preview = () =>
      gantt.querySelector('[data-move-preview="jo-1003-20"]')?.getAttribute('data-from-ms');
    await waitFor(() => {
      expect(preview()).toBe(String(Date.UTC(2026, 10, 4, 11, 45)));
    });
    await waitFor(() => {
      expect(spoken()).toContain('2026-11-04 12:45');
    });
    const region = document.getElementById('announcer-polite') as HTMLElement;
    const announced: string[] = [];
    const observer = new MutationObserver(() => {
      if (region.textContent !== '' && region.textContent !== null) {
        announced.push(region.textContent);
      }
    });
    observer.observe(region, { childList: true, characterData: true, subtree: true });

    await userEvent.keyboard('{ArrowLeft}');
    expect(preview()).toBe(String(Date.UTC(2026, 10, 4, 11, 45)));
    await userEvent.keyboard('{ArrowRight}');

    // The Hours step of 15 min from 12:45 is 13:00.
    await waitFor(() => {
      expect(preview()).toBe(String(Date.UTC(2026, 10, 4, 12, 0)));
    });
    await waitFor(() => {
      expect(spoken()).toContain('2026-11-04 13:00');
    });
    observer.disconnect();
    expect(announced).toHaveLength(1);
    expect(announced[0]).toContain('2026-11-04 13:00');
    await userEvent.keyboard('{Escape}');
  });

  it('Move in Details starts a move without dragging: Later, Next machine and Apply write the draft and focus the block', async () => {
    using _browser = vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Europe/Stockholm');
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await userEvent.dblClick(gantt.querySelector('[data-block="jo-1001-10"]') as HTMLElement);
    const panel = await findDetails();

    await chooseDetailsAction(panel, 'Move');

    const controls = within(panel).getByRole('group', { name: 'Move 1001.10' });
    await userEvent.click(within(controls).getByRole('button', { name: 'Later' }));
    await waitFor(() => {
      expect(controls.textContent).toContain(
        'CNC 1, 2026-11-04 06:00 to 2026-11-04 12:15. 1 row moves with it.',
      );
    });
    await userEvent.click(within(controls).getByRole('button', { name: 'Next machine' }));
    await waitFor(() => {
      expect(controls.textContent).toContain('CNC 2, 2026-11-04 06:00');
    });

    await userEvent.click(within(controls).getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(detailsOpen()).toBe(false);
    });
    expect(screen.getByRole('button', { name: 'My draft, 2 changes' })).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('data-block')).toBe('jo-1001-10');
    });
    expect(document.activeElement?.getAttribute('aria-label')).toContain('CNC 2');
  });

  it('Move in Details of a locked row is drawn disabled with the reason', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    await userEvent.dblClick(gantt.querySelector('[data-block="jo-1002-10"]') as HTMLElement);
    const panel = await findDetails();

    await userEvent.click(within(panel).getByRole('button', { name: 'Actions for 1002.10' }));
    const menu = await screen.findByRole('menu', { name: 'Actions for 1002.10' });
    const move = within(menu).getByRole('menuitem', { name: 'Move' });
    expect(move.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(move.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Cannot move 1002.10: locked.',
    );
  });

  it('#918 Escape closes the hover card before cancelling move mode; a locked row refuses a move', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();
    rowOf(gantt, 'jo-1003-10').focus();
    await userEvent.keyboard('{ArrowRight}');
    const block = document.activeElement;
    await screen.findByRole('tooltip');
    await userEvent.keyboard('m');
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => {
      expect(gantt.querySelector('[data-move-preview="jo-1003-10"]')).not.toBeNull();
    });

    expect(screen.getByRole('tooltip')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(document.activeElement).toBe(block);
    expect(block?.getAttribute('data-move-mode')).toBe('true');
    expect(gantt.querySelector('[data-move-preview="jo-1003-10"]')).not.toBeNull();
    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(gantt.querySelector('[data-move-preview]')).toBeNull();
    });
    await waitFor(() => {
      expect(spoken()).toBe('Move cancelled.');
    });
    expect(screen.queryByRole('button', { name: /My draft, \d+ change/ })).toBeNull();

    rowOf(gantt, 'jo-1002-10').focus();
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('m');
    await waitFor(() => {
      expect(spoken()).toBe('Cannot move 1002.10: locked.');
    });
    expect(document.activeElement?.getAttribute('data-move-mode')).toBeNull();
  });
});
