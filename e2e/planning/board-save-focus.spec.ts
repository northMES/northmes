// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { block, move, openDraft, openPlanner, prepareBoard, save } from './draft-planners.ts';

test.use({ plugins: [], actionTimeout: 10000 });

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
  await expect(block(page, first)).toBeVisible();
  await jobs.first().focus();
  await expect(jobs.first()).toBeFocused();
  await expect(jobs.last()).not.toBeInViewport();
  const scroll = () => grid.evaluate((node) => node.scrollLeft);
  const before = await scroll();
  const count = await jobs.count();
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(jobs.nth(i)).toBeFocused();
    expect(await scroll()).toBe(before);
  }
  await expect(jobs.last()).toBeFocused();
  await expect(jobs.last()).toBeInViewport({ ratio: 0.99 });
  expect(await scroll()).toBe(before);
  await checkA11y('Last unplaced job on a narrow board');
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
    await expect(block(page, order)).toHaveAccessibleName(/08:00 to Tue .* 09:00/);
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
    await expect(block(page, order)).toHaveAccessibleName(/08:00 to Tue .* 09:00/);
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
