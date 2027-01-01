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
  test(`#1407 ${view} keeps keyboard move times clear of focus, the sticky header, hover card and zoom controls through viewport and column resizes`, async ({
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
    const geometry = () =>
      grid.evaluate((node) => {
        const sticky = node
          .querySelector('[data-tree-pane], [role="rowheader"]')
          ?.getBoundingClientRect();
        const focus = document.activeElement?.getBoundingClientRect();
        const tooltip = node.querySelector<HTMLElement>('[data-drag-tooltip]');
        const outline = node.querySelector('[data-move-preview]')?.getBoundingClientRect();
        if (!sticky || !focus || !tooltip || !outline) throw new Error('Missing move geometry');
        const box = tooltip.getBoundingClientRect();
        const card = document
          .querySelector('[role="tooltip"]:not([hidden],[data-closed])')
          ?.getBoundingClientRect();
        const clear = (other: DOMRect) =>
          box.bottom <= other.top ||
          box.top >= other.bottom ||
          box.left >= other.right ||
          box.right <= other.left;
        const gridBox = node.getBoundingClientRect();
        const zoom = document.querySelector('[data-zoom-band]')?.getBoundingClientRect();
        const header = node.querySelector('[aria-rowindex="1"]')?.getBoundingClientRect();
        // The label normally ignores the pointer. Hit-test both ends of each line to catch
        // clipping or an opaque layer above the text even when the box is in the viewport.
        const pointerEvents = tooltip.style.pointerEvents;
        const range = document.createRange();
        range.selectNodeContents(tooltip);
        let painted: boolean;
        try {
          tooltip.style.pointerEvents = 'auto';
          const lines = [...range.getClientRects()];
          painted =
            lines.length > 0 &&
            lines.every((line) =>
              [line.left + 1, line.right - 1].every(
                (x) => document.elementsFromPoint(x, line.top + line.height / 2)[0] === tooltip,
              ),
            );
        } finally {
          tooltip.style.pointerEvents = pointerEvents;
        }
        return {
          painted,
          clearOfHeader: header && clear(header),
          firstStepVisible:
            outline.left >= sticky.right &&
            focus.right > sticky.right &&
            box.top >= gridBox.top &&
            box.bottom <= gridBox.bottom,
          insideTimeline: box.right <= gridBox.right && box.left >= sticky.right,
          clearOfZoom: zoom && clear(zoom),
          clearOfFocus: clear(focus),
          clearOfCard: card && clear(card),
          fits:
            tooltip.scrollWidth <= tooltip.clientWidth &&
            tooltip.scrollHeight <= tooltip.clientHeight,
        };
      });
    const visible = {
      painted: true,
      clearOfHeader: true,
      insideTimeline: true,
      clearOfZoom: true,
      clearOfFocus: true,
      clearOfCard: true,
      fits: true,
    };
    expect(await geometry()).toEqual({ ...visible, firstStepVisible: true });
    // At 320 px the card sits below the block on the tall board and above it on the short
    // board. Reducing the height alone must also move the label clear of the zoom buttons.
    for (const [width, height] of [
      [768, 900],
      [640, 900],
      [480, 900],
      [320, 900],
      [320, 720],
      [320, 640],
    ] as const) {
      await page.setViewportSize({ width, height });
      if (height === 900) await page.keyboard.press('ArrowRight');
      await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
      await expect(block).toBeFocused();
      await expect(label).toBeInViewport({ ratio: 1 });
      await checkA11y(`${view} keyboard move at ${width} by ${height}`);
      expect(await geometry(), `${width} by ${height}`).toMatchObject(visible);
    }

    await page.setViewportSize({ width: 920, height: 900 });
    await expect(page.locator('#sidebar-group-planning')).toHaveCSS('opacity', '1');
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    await expect(block).toBeFocused();
    const handle = page.getByRole('separator', {
      name: view === 'board' ? 'Resize the Machines column' : 'Resize the tree pane',
    });
    const grip = await handle.boundingBox();
    if (!grip) throw new Error('Missing resize grip');
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 48, y, { steps: 5 });
    await expect(block).toBeFocused();
    await page.mouse.up();
    await expect.poll(async () => (await handle.boundingBox())?.x).toBeGreaterThan(grip.x + 20);
    await expect(block).toBeFocused();
    await expect.poll(geometry).toMatchObject({
      insideTimeline: true,
      fits: true,
      clearOfFocus: true,
      clearOfZoom: true,
      clearOfHeader: true,
      painted: true,
    });
    await checkA11y(`${view} keyboard move after resizing the sticky column`);
  });
}
