// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import type { Locator } from '@playwright/test';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { block, move, openDraft, openPlanner, prepareBoard, save } from './draft-planners.ts';

test.use({ plugins: [], actionTimeout: 10000 });

// Native arrow scrolling can start after keyup. Wait for the grid or pointer target to settle.
function settledPosition(target: Locator) {
  return target.evaluate(async (node) => {
    const measure = () => {
      const box = node.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, left: node.scrollLeft };
    };
    let position = measure();
    let still = 0;
    while (still < 5) {
      await new Promise<number>(requestAnimationFrame);
      const next = measure();
      still =
        next.x === position.x && next.y === position.y && next.left === position.left
          ? still + 1
          : 0;
      position = next;
    }
    return position;
  });
}

test('#1379 arrowing through unplaced jobs keeps the time axis still', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const first = uniqueCode('UNPLACED');
  const orders = [first, ...Array.from({ length: 3 }, () => uniqueCode('UNPLACED'))];
  await prepareBoard(page, (await newArticle()).code, orders);
  await page.setViewportSize({ width: 390, height: 800 });
  const grid = page.getByRole('grid', { name: /board/ });
  const jobs = grid.getByRole('row', { name: /^Not placed/ }).getByRole('gridcell');
  const previous = grid.getByRole('button', { name: 'Previous unplaced job' });
  const next = grid.getByRole('button', { name: 'Next unplaced job' });
  await expect(block(page, first)).toBeVisible();
  await jobs.first().focus();
  await expect(jobs.first()).toBeFocused();
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(jobs.last()).not.toBeInViewport();
  const scroll = () => grid.evaluate((node) => node.scrollLeft);
  const before = await scroll();
  const pressAtEdge = async (key: 'ArrowLeft' | 'ArrowRight') => {
    const initial = await scroll();
    await page.keyboard.press(key);
    const settled = await settledPosition(grid);
    await expect(key === 'ArrowLeft' ? jobs.first() : jobs.last()).toBeFocused();
    expect(settled.left).toBe(initial);
  };
  const count = await jobs.count();
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(jobs.nth(i)).toBeFocused();
    await expect(previous).toBeEnabled();
    if (i < count - 1) await expect(next).toBeEnabled();
    expect(await scroll()).toBe(before);
  }
  await expect(jobs.last()).toBeFocused();
  await expect(next).toBeDisabled();
  await expect(jobs.last()).toBeInViewport({ ratio: 0.99 });
  expect(await scroll()).toBe(before);
  await pressAtEdge('ArrowRight');
  await checkA11y('Last unplaced job on a narrow board');
  await page.keyboard.press('ArrowDown');
  const machine = grid.locator('[data-machine] [role="gridcell"]:focus');
  await expect(machine).toBeFocused();
  await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
  await checkA11y('Machine focused below overflowing unplaced jobs');
  // Swipe back from the job still in view, even after focus left the strip.
  const beforeSwipe = await scroll();
  const swipe = (
    dx: number,
    dy: number,
    interruption?: 'cancel' | 'remaining' | 'multiMove' | 'outside',
  ) =>
    jobs.last().evaluate(
      (target, { dx, dy, interruption }) => {
        const touch = (clientX: number, clientY: number) =>
          new Touch({ identifier: 1, target, clientX, clientY });
        const start = touch(200, 280);
        target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [start] }));
        // A second finger outside the strip does not send its touchstart to this job.
        const outside = new Touch({
          identifier: 2,
          target: document.body,
          clientX: 80,
          clientY: 400,
        });
        if (interruption === 'outside') {
          // The first finger stays still until the second has already lifted.
          document.body.dispatchEvent(
            new TouchEvent('touchstart', {
              bubbles: true,
              touches: [start, outside],
              changedTouches: [outside],
            }),
          );
          document.body.dispatchEvent(
            new TouchEvent('touchend', {
              bubbles: true,
              touches: [start],
              changedTouches: [outside],
            }),
          );
        }
        if (interruption === 'multiMove') {
          target.dispatchEvent(
            new TouchEvent('touchmove', { bubbles: true, touches: [start, outside] }),
          );
        }
        if (interruption === 'cancel') {
          target.dispatchEvent(
            new TouchEvent('touchcancel', { bubbles: true, changedTouches: [start] }),
          );
        }
        target.dispatchEvent(
          new TouchEvent('touchend', {
            bubbles: true,
            touches: interruption === 'remaining' ? [outside] : [],
            changedTouches: [touch(200 + dx, 280 + dy)],
          }),
        );
      },
      { dx, dy, interruption },
    );
  await swipe(40, 100);
  await expect(machine).toBeFocused();
  await swipe(80, 0, 'cancel');
  await expect(machine).toBeFocused();
  await swipe(80, 0, 'remaining');
  await expect(machine).toBeFocused();
  await swipe(80, 0, 'multiMove');
  await expect(machine).toBeFocused();
  await swipe(80, 0, 'outside');
  await expect(machine).toBeFocused();
  await swipe(80, 0);
  await expect(jobs.nth(count - 2)).toBeFocused();
  await expect(jobs.nth(count - 2)).toBeInViewport({ ratio: 0.99 });
  expect(await scroll()).toBe(beforeSwipe);
  await page.keyboard.press('ArrowDown');
  await expect(machine).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(jobs.first()).toBeFocused();
  const machineScroll = await scroll();
  // Click at the visible pointer target. Locator.click scrolls the sticky header into
  // the timeline's padded area before dispatching any pointer event.
  const clickStep = async (name: string) => {
    const button = grid.getByRole('button', { name });
    await expect(button).toBeInViewport({ ratio: 0.99 });
    const point = await settledPosition(button);
    await page.mouse.click(point.x, point.y);
    expect(await scroll()).toBe(machineScroll);
  };
  await clickStep('Next unplaced job');
  await expect(jobs.nth(1)).toBeFocused();
  await expect(jobs.nth(1)).toBeInViewport({ ratio: 0.99 });
  await clickStep('Previous unplaced job');
  await expect(jobs.first()).toBeFocused();
  await expect(jobs.first()).toBeInViewport({ ratio: 0.99 });
  expect(await scroll()).toBe(machineScroll);
  await pressAtEdge('ArrowLeft');
});

test('#95 an unrelated refresh during Save cannot focus the old unplaced job', async ({
  page,
  browser,
  baseURL,
  newArticle,
  checkA11y,
}) => {
  const order = uniqueCode('SAVE');
  const other = uniqueCode('OTHER');
  const { href, from } = await prepareBoard(page, (await newArticle()).code, [order, other]);
  const context = await browser.newContext({ baseURL });
  const commit = Promise.withResolvers<void>();
  const delta = Promise.withResolvers<void>();
  let holdDelta = false;
  try {
    const planner = await openPlanner(context, href);
    await move(page, order, `${from} 08:00`);
    const drawer = await openDraft(page);
    await page.route('**/graphql', async (route) => {
      const { operationName } = route.request().postDataJSON();
      if (operationName === 'PlanningCommitScheduleChanges') await commit.promise;
      if (holdDelta && operationName === 'PlanningBoardChanges') await delta.promise;
      return route.fallback();
    });
    const saving = page.waitForRequest(
      (request) =>
        request.url().endsWith('/graphql') &&
        request.postDataJSON().operationName === 'PlanningCommitScheduleChanges',
    );
    await drawer.getByRole('button', { name: 'Save changes' }).press('Enter');
    await saving;
    await move(planner, other, `${from} 10:00`);
    // The drawer hides the grid from assistive technology while the other job refreshes.
    await expect(page.locator(`[data-job-order="${other}.10"]`)).toContainText('Soft lock:');
    holdDelta = true;
    commit.resolve();
    await expect(drawer).toBeHidden();
    await expect(block(page, order)).toHaveAccessibleName(/not placed/);
    await checkA11y('Unplaced job while waiting for the saved plan');
    await expect(block(page, order)).not.toBeFocused();
    await expect(page.getByRole('searchbox', { name: 'Filter orders' })).toBeFocused();
    delta.resolve();
    await expect(block(page, order)).toHaveAccessibleName(
      new RegExp(`${from} 08:00( CES?T)? to ${from} 09:00`),
    );
    await expect(block(page, order)).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
    await checkA11y('Committed job after another planner reserved a different job');
    await openDraft(planner);
    await save(planner);
  } finally {
    commit.resolve();
    delta.resolve();
    await context.close();
  }
});

for (const action of ['typing a filter', 'leaving the filter and returning']) {
  test(`#95 ${action} cancels focus restoration while Save refreshes the board`, async ({
    page,
    newArticle,
    checkA11y,
  }) => {
    const order = uniqueCode('FOCUS');
    const { from } = await prepareBoard(page, (await newArticle()).code, [order]);
    await move(page, order, `${from} 08:00`);
    await openDraft(page);
    const gate = Promise.withResolvers<void>();
    const refreshing = Promise.withResolvers<void>();
    let committing = false;
    await page.route('**/graphql', async (route) => {
      const { operationName } = route.request().postDataJSON();
      // Let reservation refreshes finish before Save. Only delay the committed plan.
      if (operationName === 'PlanningCommitScheduleChanges') committing = true;
      if (
        committing &&
        (operationName === 'PlanningBoardChanges' || operationName === 'TimelineChunk')
      ) {
        refreshing.resolve();
        await gate.promise;
      }
      return route.fallback();
    });
    const filter = page.getByRole('searchbox', { name: 'Filter orders' });
    try {
      await save(page);
      await refreshing.promise;
      await expect(filter).toBeFocused();
      if (action === 'typing a filter') {
        await filter.fill(order);
        await expect(page).toHaveURL(new RegExp(`q=${order}`));
      } else {
        await filter.press('Shift+Tab');
        await expect(page.getByRole('button', { name: 'Go to now' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(filter).toBeFocused();
      }
    } finally {
      gate.resolve();
    }
    await expect(block(page, order)).toHaveAccessibleName(
      new RegExp(`${from} 08:00( CES?T)? to ${from} 09:00`),
    );
    await checkA11y(`Saved job after ${action}`);
    await expect(filter).toBeFocused();
  });
}

test('#95 Save focuses the cluster containing the confirmed job even when it is second', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const first = uniqueCode('FIRST');
  const second = uniqueCode('SECOND');
  const { from } = await prepareBoard(page, (await newArticle()).code, [first, second]);
  await move(page, first, `${from} 08:00`);
  await openDraft(page);
  await save(page);
  await expect(block(page, first)).toBeFocused();
  // Focusing an unplaced job must not pan the time axis away from the saved job.
  await expect(block(page, second)).toBeInViewport();
  const savedLeft = () => block(page, first).evaluate((job) => job.getBoundingClientRect().left);
  const before = await savedLeft();
  await move(page, second, `${from} 09:00`);
  expect(await savedLeft()).toBeCloseTo(before, 0);
  await openDraft(page);
  await page.goto(planningLinks.board({ plant }, { source: 'plant', zoom: 'quarter', from }).href);
  const cluster = page.getByRole('gridcell', { name: /^2 jobs, Tue .* 08:00 to Tue .* 10:00/ });
  await expect(cluster).toHaveAccessibleName(/1 changed in your draft/);
  await openDraft(page);
  await save(page);
  await expect(cluster).toBeFocused();
  await checkA11y('Committed job in a focused cluster');
});

test('#1380 placing the last job keeps the step buttons at the end of Not placed', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const first = uniqueCode('STEP');
  const orders = [first, ...Array.from({ length: 3 }, () => uniqueCode('STEP'))];
  const { from } = await prepareBoard(page, (await newArticle()).code, orders);
  await page.setViewportSize({ width: 390, height: 800 });
  const grid = page.getByRole('grid', { name: /board/ });
  const jobs = grid.getByRole('row', { name: /^Not placed/ }).getByRole('gridcell');
  await expect(block(page, first)).toBeVisible();
  await jobs.first().press('End');
  await expect(jobs.last()).toBeFocused();
  const count = await jobs.count();
  const orderAt = async (index: number) => {
    const number = await jobs.nth(index).getAttribute('data-job-order');
    if (!number) throw new Error('Missing unplaced job number');
    return number.replace(/\.10$/, '');
  };
  const last = await orderAt(count - 1);
  const replacement = block(page, await orderAt(count - 2));
  const neighbour = block(page, await orderAt(count - 3));
  await move(page, last, `${from} 08:00`);
  await expect(jobs).toHaveCount(count - 1);
  await expect(replacement).toBeInViewport({ ratio: 0.99 });
  const previous = grid.getByRole('button', { name: 'Previous unplaced job' });
  const next = grid.getByRole('button', { name: 'Next unplaced job' });
  await expect(previous).toBeEnabled();
  await expect(next).toBeDisabled();
  await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
  const before = await settledPosition(grid);
  for (const [button, job] of [
    [previous, neighbour],
    [next, replacement],
  ] as const) {
    await expect(button).toBeEnabled();
    const point = await settledPosition(button);
    await page.mouse.click(point.x, point.y);
    await expect(job).toBeFocused();
    await expect(job).toBeInViewport({ ratio: 0.99 });
    expect((await settledPosition(grid)).left).toBe(before.left);
  }
  await expect(next).toBeDisabled();
  await checkA11y('Browsing the remaining unplaced jobs after placing the last job');
});

test('#1380 the unplaced stepper follows the successor through other planner moves', async ({
  page,
  browser,
  baseURL,
  newArticle,
  checkA11y,
}) => {
  const orders = Array.from({ length: 5 }, () => uniqueCode('FOLLOW'));
  const { href, from } = await prepareBoard(page, (await newArticle()).code, orders);
  const grid = page.getByRole('grid', { name: /board/ });
  const jobs = grid.getByRole('row', { name: /^Not placed/ }).getByRole('gridcell');
  const context = await browser.newContext({ baseURL });
  try {
    const planner = await openPlanner(context, href);
    // Keep this test independent of jobs already in the plant.
    await page.getByRole('searchbox', { name: 'Filter orders' }).fill('FOLLOW');
    await expect(jobs).toHaveCount(5);
    const [a, b, c, d, e] = await jobs.evaluateAll((cells) =>
      cells.map((cell) => cell.getAttribute('data-job-order')?.replace(/\.10$/, '')),
    );
    if (!a || !b || !c || !d || !e) throw new Error('Expected five unplaced jobs');
    await block(page, c).focus();
    const place = async (order: string, hour: string, remaining: number) => {
      await move(planner, order, `${from} ${hour}:00`);
      await openDraft(planner);
      await save(planner);
      await expect(jobs).toHaveCount(remaining);
    };
    await place(a, '10', 4);
    await expect(block(page, c)).toBeFocused();
    await place(c, '11', 3);
    const next = grid.getByRole('button', { name: 'Next unplaced job' });
    const previous = grid.getByRole('button', { name: 'Previous unplaced job' });
    // B, D, E: D took C's position after A left.
    await expect(previous).toBeEnabled();
    await expect(next).toBeEnabled();
    await place(b, '12', 2);
    // D, E: follow D to the first position without another focus event.
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();
    const point = await settledPosition(next);
    await page.mouse.click(point.x, point.y);
    await expect(block(page, e)).toBeFocused();
    await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
    await checkA11y('Unplaced jobs after another planner placed three jobs');
  } finally {
    await context.close();
  }
});
