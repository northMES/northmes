// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test.use({ viewport: { width: 1440, height: 900 } });

test('#897 scrolls the pilot Gantt at Day zoom with a bounded row window', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(`${planningLinks.gantt({ plant }).href}?zoom=day&from=2026-11-04&volume=pilot`);
  const grid = page.getByRole('treegrid', { name: /order Gantt/ });
  await expect(grid).toBeVisible();
  // Load all five pages before recording. Only the time header precedes the 2,000 tree rows.
  await expect
    .poll(
      () =>
        grid.evaluate((node) => {
          node.scrollTop = node.scrollHeight;
          return node.getAttribute('aria-rowcount');
        }),
      { timeout: 20000 },
    )
    .toBe('2001');
  await grid.evaluate((node) => {
    node.scrollTop = 0;
  });
  const first = grid.locator('[aria-rowindex="2"]');
  await first.focus();
  await expect(grid.locator('[data-link]').first()).toBeVisible();
  await checkA11y('pilot Gantt at Day zoom');
  const measurements = await grid.evaluate(async (node) => {
    const tasks: number[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) tasks.push(entry.duration);
    });
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
    const frames: number[] = [];
    let peak = 0;
    let last = await frame();
    observer.observe({ type: 'longtask' });
    for (let step = 1; step <= 120; step++) {
      node.scrollTop = step * 48;
      const now = await frame();
      frames.push(now - last);
      last = now;
      peak = Math.max(peak, node.querySelectorAll('[data-row-id]').length);
    }
    await frame();
    observer.disconnect();
    return {
      peak,
      p95: frames.sort((a, b) => a - b)[113] ?? Infinity,
      longest: Math.max(0, ...tasks),
    };
  });
  expect(measurements.peak).toBeLessThan(60);
  await expect(first).toBeFocused();
  await expect(grid.locator('[aria-rowindex="4"]')).toHaveCount(0);
  await expect(grid.locator('[aria-rowindex="150"]')).toBeVisible();
  await page.keyboard.press('End');
  await expect(grid.locator('[aria-rowindex="2001"]')).toBeFocused();
  await expect(grid.locator('[aria-rowindex="2001"]')).toBeInViewport();
  await checkA11y('last row of the pilot Gantt');
  // As for zoom gestures, the frame budget is meaningful only on the planner PC class.
  if (process.env.NORTHMES_PERF === '1') {
    expect(measurements.p95).toBeLessThanOrEqual(17);
    expect(measurements.longest).toBeLessThanOrEqual(50);
  }
});

test('#897 links follow measured row heights', async ({ page, signIn, checkA11y }) => {
  await signIn(`${planningLinks.gantt({ plant }).href}?zoom=day&from=2026-11-04&volume=pilot`);
  const grid = page.getByRole('treegrid', { name: /order Gantt/ });
  const block = grid.locator('[data-block="jo-2000-10"]');
  await expect(block).toBeVisible();
  const lead = grid.locator('[data-link="jo-2000-10-jo-2000-20"] [data-lead]');
  const origin = () => lead.evaluate((path) => path.getBoundingClientRect().top);
  const before = await origin();
  await grid.locator('[aria-rowindex="2"]').evaluate((row) => {
    row.style.height = `${row.offsetHeight + 20}px`;
  });
  await expect.poll(origin).toBeCloseTo(before + 20, 0);
  await checkA11y('pilot Gantt with a taller order row');
});

test('#897 a drag survives vertical scrolling', async ({ page, signIn, checkA11y }) => {
  await signIn(`${planningLinks.gantt({ plant }).href}?zoom=day&from=2026-11-04&volume=pilot`);
  const grid = page.getByRole('treegrid', { name: /order Gantt/ });
  const block = grid.locator('[data-block="jo-2000-10"]');
  await expect(block).toBeVisible();
  const box = await block.boundingBox();
  const pane = await grid.locator('[data-tree-pane]').first().boundingBox();
  if (!box || !pane) throw new Error('Expected the pilot block and tree pane');
  const x = Math.max(box.x, pane.x + pane.width) + 10;
  await page.mouse.move(x, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(x + 50, box.y + 10, { steps: 4 });
  const preview = grid.locator('[data-move-preview="jo-2000-10"]');
  await expect(preview).toBeAttached();
  await grid.locator('[aria-rowindex="2"]').focus();
  await grid.evaluate((node) => {
    node.scrollTop = 5000;
  });
  await expect(grid.locator('[aria-rowindex="5"]')).toHaveCount(0);
  await expect(preview).toBeAttached();
  await checkA11y('pilot Gantt during a drag after scrolling');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
});
