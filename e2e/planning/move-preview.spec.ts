// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test.use({
  plugins: [],
  locale: 'en-US',
  timezoneId: 'America/New_York',
  viewport: { width: 920, height: 900 },
});

for (const view of ['board', 'gantt'] as const) {
  test(`#1407 ${view} keeps the keyboard move and its full plant times visible clear of focus`, async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(coreLinks.settings.plantFormats({ plant }).href);
    const clock = page.getByRole('combobox', { name: 'Clock' });
    const date = page.getByRole('combobox', { name: 'Date format' });
    if ((await clock.inputValue()) !== 'h12' || (await date.inputValue()) !== 'dmyDot') {
      await clock.selectOption('h12');
      await date.selectOption('dmyDot');
      await page.getByRole('textbox', { name: 'Reason' }).fill('Match the shift sheet');
      await page.getByRole('button', { name: 'Save formats' }).click();
      await expect(page.locator('form').getByText('Formats saved.', { exact: true })).toBeVisible();
      await checkA11y('Plant clock and date saved');
    }
    await page.goto(planningLinks[view]({ plant }, { zoom: 'week', from: '2026-11-02' }).href);
    const grid = page.getByRole(view === 'board' ? 'grid' : 'treegrid');
    const block = grid.locator(
      view === 'board'
        ? '[role="gridcell"][data-job-order="1001.10"]'
        : '[data-block="jo-1001-10"]',
    );
    await expect(block).toBeVisible();
    await block.focus();
    await page.keyboard.press('m');
    await page.keyboard.press('ArrowRight');
    const label = grid.locator('[data-drag-tooltip]');
    await expect(label).toHaveText(
      /^04\.11\.2026 6:00 am (CET|GMT\+1) to 04\.11\.2026 12:15 pm (CET|GMT\+1), \+1 row moves$/,
    );
    await expect(block).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
    await checkA11y(`${view} keyboard move preview`);
    await expect(label).toBeInViewport({ ratio: 1 });
    await expect(grid.locator('[data-move-preview]')).toBeInViewport({ ratio: 1 });
    await expect(block).toBeInViewport();
    const visible = await grid.evaluate((node) => {
      const sticky = node
        .querySelector('[data-tree-pane], [role="rowheader"]')
        ?.getBoundingClientRect();
      const focus = document.activeElement?.getBoundingClientRect();
      const tooltip = node.querySelector<HTMLElement>('[data-drag-tooltip]');
      const outline = node.querySelector('[data-move-preview]')?.getBoundingClientRect();
      if (!sticky || !focus || !tooltip || !outline) throw new Error('Missing move geometry');
      const box = tooltip.getBoundingClientRect();
      const card = document.querySelector('[role="tooltip"]')?.getBoundingClientRect();
      const clear = (other: DOMRect) =>
        box.bottom <= other.top ||
        box.top >= other.bottom ||
        box.left >= other.right ||
        box.right <= other.left;
      const gridBox = node.getBoundingClientRect();
      return {
        insideGrid:
          box.right <= gridBox.right &&
          box.top >= gridBox.top &&
          box.bottom <= gridBox.bottom &&
          box.left >= sticky.right &&
          outline.left >= sticky.right &&
          focus.right > sticky.right,
        clearOfFocus: clear(focus),
        clearOfCard: card && clear(card),
        fits:
          tooltip.scrollWidth <= tooltip.clientWidth &&
          tooltip.scrollHeight <= tooltip.clientHeight,
      };
    });
    expect(visible).toEqual({
      insideGrid: true,
      clearOfFocus: true,
      clearOfCard: true,
      fits: true,
    });
  });
}
