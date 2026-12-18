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
  await signIn(`${planningLinks.gantt({ plant }).href}?zoom=day&from=2026-11-04&preview=pilot`);
  const grid = page.getByRole('treegrid', { name: /order Gantt/ });
  await expect(grid).toBeVisible();
  // Load all five pages before recording. The two sticky rows precede the 2,000 tree rows.
  for (let loaded = 100; loaded < 500; loaded += 100) {
    await expect(grid.locator('[data-more-rows]')).toContainText(`${loaded} of 500`);
    await grid.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
  }
  await expect(grid).toHaveAttribute('aria-rowcount', '2002');
  await grid.evaluate((node) => {
    node.scrollTop = 0;
  });
  const first = grid.locator('[aria-rowindex="3"]');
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
  await expect(grid.locator('[aria-rowindex="130"]')).toBeVisible();
  await page.keyboard.press('End');
  await expect(grid.locator('[aria-rowindex="2002"]')).toBeFocused();
  await checkA11y('last row of the pilot Gantt');
  // As for zoom gestures, the frame budget is meaningful only on the planner PC class.
  if (process.env.NORTHMES_PERF === '1') {
    expect(measurements.p95).toBeLessThanOrEqual(17);
    expect(measurements.longest).toBeLessThanOrEqual(50);
  }
});
