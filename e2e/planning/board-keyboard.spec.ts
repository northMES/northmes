// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';
import { discardAndUndo } from './draft-discard.ts';

// The keyboard of the planning board grid (plan 07, Grid semantics and focus, Gates; design D3,
// TA10, TA11, IN6 to IN8): one Tab stop that enters at the job order nearest now, the arrow keys
// along and between machine rows, the row header column and the group button; move mode, which
// changes the machine and the start and announces both, the My draft drawer, the block menu and
// the Move dialog. The board reads the fixture G1, so the cells are the same in every run.

/** The board page of the seed plant with its search. */
function boardHref(search: Record<string, string>): string {
  return `${planningLinks.board({ plant }).href}?${new URLSearchParams(search).toString()}`;
}

test.describe('the planning board keyboard', () => {
  test('changing a filter opens the linked job order at the first match', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(boardHref({ zoom: 'week', from: '2026-11-23', order: 'po-1003', q: 'NONE' }));
    await expect(page.getByRole('heading', { name: 'No orders match NONE' })).toBeVisible();
    await checkA11y('Linked order with no filter matches');
    await page.getByRole('searchbox', { name: 'Filter orders' }).fill('1003');
    await expect(page.getByRole('dialog', { name: /1003\.10 Turn/ })).toHaveCSS('opacity', '1');
    await checkA11y('Linked order after the filter jump');
    await page.keyboard.press('Escape');
    await expect(page.locator('[role="gridcell"][data-job-order="1003.10"]')).toBeFocused();
    await expect(page.getByRole('tooltip').filter({ hasText: '1003.10' })).toHaveCSS(
      'opacity',
      '1',
    );
    await checkA11y('Filtered board after closing Details');
  });

  test('#89 a link outside the week returns focus to the order filter', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(boardHref({ zoom: 'week', from: '2026-11-23', order: 'po-1003' }));
    const details = page.getByRole('dialog', { name: 'Order not found in this view' });
    await expect(details).toHaveCSS('opacity', '1');
    await checkA11y('Linked order outside the week');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('searchbox', { name: 'Filter orders' })).toBeFocused();
    await checkA11y('Board after dismissing the missing order');
  });
  test('#895 a job spanning maintenance leaves its closure reason reachable', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(boardHref({ zoom: 'week', from: '2026-11-06', preview: 'maintenance' }));
    const board = page.getByRole('grid', { name: /board/ });
    const job = board.locator('[role="gridcell"][data-job-order="1006.10"]');
    await expect(job).toBeVisible();
    const info = board.getByRole('button', { name: /Mill service/ });
    const reason = page.getByRole('tooltip', { name: /Mill service/ });
    await info.hover({ timeout: 5000 });
    await expect(reason).toBeVisible();
    await checkA11y('Mill service inside a job spanning the weekend');
    await page.mouse.move(0, 0);
    await expect(reason).toBeHidden();
    await job.focus();
    await page.keyboard.press('ArrowRight');
    await expect(info).toBeFocused();
    await expect(info).toHaveAttribute('tabindex', '0');
    await expect(board.locator('[tabindex="0"]')).toHaveCount(1);
    await expect(reason).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reason).toBeHidden();
    await expect(info).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(job).toBeFocused();
    await expect(info).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('Tab');
    await expect(board.locator(':focus')).toHaveCount(0);
  });

  test('ADR0021 Tab enters the grid once, the arrow keys move between job orders and rows, and focus stays clear of the sticky axes', async ({
    page,
    signIn,
  }) => {
    await signIn(boardHref({ zoom: 'week', from: '2026-11-02' }));
    // The grid's skeleton has the same role and name while it loads, so wait for it to be done.
    const board = page.getByRole('grid', { name: /board/ });
    await expect(board).toBeVisible();
    await expect(board).not.toHaveAttribute('aria-busy', 'true');
    const cell = (job: string) => board.locator(`[role="gridcell"][data-job-order="${job}"]`);

    await expect(board.locator('[tabindex="0"]')).toHaveCount(1);
    await cell('1001.10').focus();
    await page.keyboard.press('End');
    await expect(cell('1004.10')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(cell('1001.20')).toBeFocused();
    const ring = await cell('1001.20').evaluate((node) => getComputedStyle(node).boxShadow);
    expect(ring).toContain('0px 0px 0px 2px');
    await page.keyboard.press('ArrowLeft');
    const machine = board.getByRole('rowheader', { name: 'CNC 2' });
    await expect(machine).toBeFocused();
    await expect(machine).toHaveCSS('box-shadow', ring);
    const swatch = board
      .getByRole('button', { name: 'Collapse Machining' })
      .locator('span[aria-hidden]')
      .first();
    const color = await swatch.evaluate((node) => getComputedStyle(node).backgroundColor);
    const edge = machine.locator('span[aria-hidden]').first();
    await expect(edge).toBeVisible();
    await expect(edge).toHaveCSS('background-color', color);
    await expect(edge).toHaveCSS('width', '6px');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('button', { name: 'Collapse Machining' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(cell('1001.10')).toBeFocused();

    // The focused block lies inside the scroller, past the sticky machine column (WCAG 2.4.11).
    await page.keyboard.press('End');
    const grid = await board.boundingBox();
    const block = await cell('1004.10').boundingBox();
    const column = await board.getByRole('rowheader', { name: 'CNC 1' }).boundingBox();
    expect(grid !== null && block !== null && column !== null).toBe(true);
    if (grid === null || block === null || column === null) return;
    expect(block.x).toBeGreaterThanOrEqual(column.x + column.width);
    expect(block.x).toBeLessThan(grid.x + grid.width);

    // Tab leaves the grid.
    await page.keyboard.press('Tab');
    await expect(board.locator(':focus')).toHaveCount(0);
  });

  test('ADR0021 move mode changes the machine and the start, announces both and puts the move in the draft', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(boardHref({ zoom: 'week', from: '2026-11-02' }));
    // The grid's skeleton has the same role and name while it loads, so wait for it to be done.
    const board = page.getByRole('grid', { name: /board/ });
    await expect(board).not.toHaveAttribute('aria-busy', 'true');
    const spoken = page.locator('#announcer-polite');
    const block = board.locator('[role="gridcell"][data-job-order="1001.10"]');
    await expect(block).toBeVisible();
    await expect(block).toHaveAccessibleName(/^1001\.10 Bracket L\s*, 600 pcs/);
    const article = block.locator('[id$="-article"]');
    await expect(article).toContainText('Bracket L');
    await expect(article).toBeInViewport({ ratio: 1 });
    const articleWidth = await block.evaluate((cell) => {
      const articleId = cell.getAttribute('aria-labelledby')?.split(' ')[1];
      return document.getElementById(articleId ?? '')?.getBoundingClientRect().width ?? 0;
    });
    expect(articleWidth).toBeGreaterThan(1);
    await block.focus();

    await page.keyboard.press('m');
    await expect(block).toHaveAttribute('data-move-mode', 'true');
    await checkA11y('move mode on the board');
    // Tue 11:30 plus a Week step of 4 h is Tue 15:30, closed, so the first step lands at Wed 06:00;
    // the second steps from there to Wed 10:00. Down steps to CNC 2, the next allowed machine.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(spoken).toHaveText(
      'CNC 2, 2026-11-04 10:00 CET to 2026-11-05 07:00 CET. 1 row moves with it. Not saved.',
    );
    await page.keyboard.press('Enter');
    await expect(spoken).toHaveText(
      '1001.10 moved to CNC 2, 2026-11-04 10:00 CET to 2026-11-05 07:00 CET. 1 row moves with it. Not saved.',
    );
    const moved = board.locator('[role="gridcell"][data-job-order="1001.10"]');
    await expect(moved).toBeFocused();
    await expect(moved).toHaveAttribute('data-states', /draft/);
    await expect(page.getByRole('button', { name: 'My draft, 2 changes' })).toBeVisible();
    await checkA11y('a job order changed in the draft on the board');

    await page.getByRole('button', { name: 'My draft, 2 changes' }).click();
    const drawer = page.locator('[role="dialog"][data-draft-drawer]');
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS('opacity', '1');
    await checkA11y('the My draft drawer on the board');
    await discardAndUndo(page, checkA11y, 'board');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();

    // The block menu and the Move dialog (D3 IN7, IN8).
    await board.locator('[role="gridcell"][data-job-order="1003.10"]').focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: 'Actions for 1003.10' });
    await expect(menu).toBeVisible();
    // The menu fades in; axe reads its text against the board until it has (#867).
    await expect(menu).toHaveCSS('opacity', '1');
    await checkA11y('the block menu');
    await page.getByRole('menuitem', { name: 'Move' }).click();
    const dialog = page.getByRole('dialog', { name: /^Move 1003\.10/ });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    // Focus starts on the current machine and stays in the dialog once the menu has faded out.
    await expect(dialog.getByRole('radio', { checked: true })).toBeFocused();
    await checkA11y('the Move dialog');
    await expect(dialog.getByRole('radio', { checked: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(board.locator('[role="gridcell"][data-job-order="1003.10"]')).toBeFocused();
  });
});
