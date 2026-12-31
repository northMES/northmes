// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import type { Page } from '@playwright/test';
import { checkA11y as checkPlanner } from '../a11y.ts';
import { expect, test, uniqueCode } from '../fixtures.ts';
import {
  block,
  move,
  openDraft,
  openMove,
  openPlanner,
  prepareBoard,
  save,
  takeReservation,
} from './draft-planners.ts';

// Keep this calendar separate from the specs that expect an unconfigured plant.
test.use({ plugins: [], actionTimeout: 10000 });

async function refreshBoard(page: Page, whileRefreshing: () => Promise<void>) {
  const gate = Promise.withResolvers<void>();
  let refresh = true;
  await page.route('**/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON();
    if (refresh && operationName === 'PlanningBoardChanges') {
      refresh = false;
      return route.fulfill({
        json: {
          data: { planningBoardChanges: { cursor: variables.after, changedJobOrderIds: null } },
        },
      });
    }
    if (!refresh && operationName === 'TimelineJobs') await gate.promise;
    return route.fallback();
  });
  try {
    const dialog = page.getByRole('dialog', { name: /Move/ });
    await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
    await whileRefreshing();
  } finally {
    gate.resolve();
  }
}

test('DR2 a STALE row can be rebased and saved', async ({
  page,
  browser,
  baseURL,
  newArticle,
  checkA11y,
}, testInfo) => {
  const order = uniqueCode('STALE');
  const { href, from } = await prepareBoard(page, (await newArticle()).code, [order]);
  const context = await browser.newContext({ baseURL });
  try {
    const planner = await openPlanner(context, href);
    await move(planner, order, `${from} 08:00`);
    const drawer = await openDraft(planner);
    await takeReservation(page, order);
    await expect(drawer).toContainText(/Reserved by Dev admin since .*\d\d:\d\d/);
    await checkPlanner(planner, testInfo, 'Private move after reservation transfer');
    await move(page, order, `${from} 10:00`, () =>
      refreshBoard(page, async () => {
        const dialog = page.getByRole('dialog', { name: /Move/ });
        await expect(dialog.getByLabel(/^Start, plant time/)).toBeFocused();
        await checkA11y('Move while the board refreshes', { busy: true });
      }),
    );
    await openDraft(page);
    await save(page);
    await expect(block(page, order)).toHaveAccessibleName(
      new RegExp(`${from} 10:00( CES?T)? to ${from} 11:00`),
    );
    await expect(block(page, order)).toBeFocused();
    await expect(page.getByRole('tooltip').filter({ hasText: `${order}.10` })).toHaveCSS(
      'opacity',
      '1',
    );
    await checkA11y('Placement after taking over the reservation');

    await planner.reload();
    await planner.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
    const changes = drawer.getByRole('list', { name: 'Changes' });
    await expect(changes.getByText(`${order}.10`, { exact: true })).toBeVisible();
    await expect(changes.getByText('STALE', { exact: true })).toBeVisible();
    await expect(changes).toContainText('Planning fields changed by Dev admin');
    const submit = drawer.getByRole('button', { name: 'Save changes' });
    await expect(submit).toBeDisabled();
    await expect(drawer).toHaveCSS('opacity', '1');
    await checkPlanner(planner, testInfo, 'Stale move after another planner saved');
    await drawer.getByRole('button', { name: 'Reapply to latest job' }).press('Enter');
    await expect(changes).toContainText('Ready to save');
    await expect(submit).toBeEnabled();
    await checkPlanner(planner, testInfo, 'Reapplied private move');
    await save(planner);
    await page.reload();
    await expect(block(page, order)).toHaveAccessibleName(
      new RegExp(`${from} 08:00( CES?T)? to ${from} 09:00`),
    );
    await checkA11y('Rebased placement in the committed plan');
  } finally {
    await context.close();
  }
});

test('Move keeps focus and ignores Enter while the board refreshes', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const order = uniqueCode('MOVE');
  const { from } = await prepareBoard(page, (await newArticle()).code, [order]);
  const dialog = await openMove(page, order, `${from} 10:00`);
  const submit = dialog.getByRole('button', { name: 'Move', exact: true });
  await submit.focus();
  await refreshBoard(page, async () => {
    await expect(submit).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(submit).toBeFocused();
    await checkA11y('Move retains focus during refresh', { busy: true });
  });
  await expect(submit).toBeEnabled();
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(block(page, order)).toBeFocused();
  await expect(page.getByRole('tooltip').filter({ hasText: order })).toHaveCSS('opacity', '1');
  await checkA11y('Move after refresh');
  await openDraft(page);
  await save(page);
});

test('IN8 Move keeps focus and Start as refreshes remove successive machines', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const order = uniqueCode('MACHINE');
  const { from } = await prepareBoard(page, (await newArticle()).code, [order], 3);
  const start = `${from} 10:00`;
  const dialog = await openMove(page, order, start);
  const machines = dialog.getByRole('radiogroup', { name: 'Machine' });
  const choices = machines.getByRole('radio');
  await expect(choices).toHaveCount(3);
  await expect(choices.first()).toBeChecked();
  let removed = 1;
  await page.route('**/graphql', async (route) => {
    if (!removed || route.request().postDataJSON().operationName !== 'TimelineJobs')
      return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    const job = json.data.planningGanttJobs.find(
      (row: { displayNumber: string }) => row.displayNumber === `${order}.10`,
    );
    if (job) {
      let skip = removed;
      json.data.planningGanttAssignments = json.data.planningGanttAssignments.filter(
        (row: { routingOperationId: string }) =>
          row.routingOperationId !== job.sourceOperationId || skip-- <= 0,
      );
    }
    return route.fulfill({ json });
  });
  await refreshBoard(page, () => checkA11y('Refreshing machine choices', { busy: true }));
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toBeFocused();
  const alert = page.locator('#announcer-assertive');
  await expect(alert).toContainText('Choose another machine.');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await checkA11y('Selected machine removed');
  removed = 2;
  await refreshBoard(page, () => expect(choices.first()).toBeFocused());
  await expect(choices).toHaveCount(1);
  const submit = dialog.getByRole('button', { name: 'Move', exact: true });
  await expect(submit).toBeEnabled();
  await expect(choices).toBeFocused();
  removed = 3;
  await refreshBoard(page, () => expect(choices).toBeFocused());
  await expect(choices).toHaveCount(0);
  await expect(machines).toBeFocused();
  await expect(machines).toHaveAccessibleDescription(/No machines are available/);
  await expect(alert).toContainText('No machines are available');
  await checkA11y('No machines left');
  removed = 2;
  await refreshBoard(page, () => expect(machines).toBeFocused());
  await expect(choices).toBeFocused();
  await expect(alert).toContainText('Choose another machine.');
  const startField = dialog.getByLabel(/^Start, plant time/);
  await startField.focus();
  removed = 3;
  await refreshBoard(page, () => expect(startField).toBeFocused());
  await expect(choices).toHaveCount(0);
  await expect(startField).toBeFocused();
  removed = 2;
  await refreshBoard(page, () => expect(startField).toBeFocused());
  await expect(choices).toHaveCount(1);
  await expect(startField).toBeFocused();
  await submit.press('Enter');
  await expect(machines).toHaveAccessibleDescription(/no longer allowed/i);
  await expect(choices).toBeFocused();
  await expect(choices).not.toBeChecked();
  await expect(dialog.getByLabel(/^Start, plant time/)).toHaveValue(start);
  await expect(dialog.getByLabel(/^Start, plant time/)).not.toHaveAttribute('aria-invalid', 'true');
  await checkA11y('Choose a replacement machine');
  await page.keyboard.press('Space');
  await expect(choices).toBeChecked();
  await expect(machines).not.toHaveAccessibleDescription(/no longer allowed/i);
  removed = 0;
  await submit.press('Enter');
  await expect(block(page, order)).toBeFocused();
  await expect(page.getByRole('tooltip').filter({ hasText: order })).toHaveCSS('opacity', '1');
  await checkA11y('Move to the replacement machine');
  await openDraft(page);
  await save(page);
});

test('DR2 Back to draft leaves an overlap private until a fresh review confirms it with a reason', async ({
  page,
  browser,
  baseURL,
  newArticle,
  checkA11y,
}, testInfo) => {
  const first = uniqueCode('FIRST');
  const second = uniqueCode('NEXT');
  const { href, from } = await prepareBoard(page, (await newArticle()).code, [first, second]);
  const context = await browser.newContext({ baseURL });
  try {
    const planner = await openPlanner(context, href);
    await move(planner, first, `${from} 10:00`);
    await openDraft(planner);
    await save(planner);
    const interval = new RegExp(`Bench, ${from} 10:00( CES?T)? to ${from} 11:00`);
    await expect(block(page, first)).toHaveAccessibleName(interval, { timeout: 10000 });
    await move(page, second, `${from} 10:00`);
    await checkA11y('Board with a private move overlapping a committed job');
    const drawer = await openDraft(page);
    const submit = drawer.getByRole('button', { name: 'Save changes' });
    await expect(drawer).toHaveCSS('opacity', '1');
    await checkA11y('Private move overlapping a committed job');
    await submit.press('Enter');
    await expect(drawer).toContainText(`${second}.10: Machine overlap with ${first}.10`);
    const reason = drawer.getByRole('textbox', { name: 'Reason' });
    await expect(reason).toBeVisible();
    await reason.fill('OK');
    await expect(submit).toBeDisabled();
    await checkA11y('Overlap needs a reason before Save');

    await reason.fill('Check the next shift first');
    await reason.press('Tab');
    await expect(submit).toBeFocused();
    await page.keyboard.press('Tab');
    const back = drawer.getByRole('button', { name: 'Back to draft' });
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(submit).toBeFocused();
    await expect(reason).toBeHidden();
    await expect(drawer).not.toContainText('To save with these conflicts');
    await expect(drawer.getByRole('list', { name: 'Changes' })).toContainText(`${second}.10`);
    await expect(drawer.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await checkA11y('Back in the draft after declining the overlap');

    await planner.reload();
    await expect(block(planner, first)).toHaveAccessibleName(interval);
    const waiting = planner.getByRole('row', { name: /^Not placed/ });
    await expect(waiting.getByRole('gridcell', { name: `${second}.10` })).toBeVisible();
    await checkPlanner(planner, testInfo, 'Unconfirmed overlap stays private');

    await page.keyboard.press('Enter');
    await expect(drawer).toContainText(`${second}.10: Machine overlap with ${first}.10`);
    await expect(reason).toHaveValue('');
    await expect(submit).toBeDisabled();
    await checkA11y('Fresh overlap review with an empty reason');
    const explanation = 'Both orders share the same press cycle';
    await reason.fill(explanation);
    await reason.press('Tab');
    await expect(submit).toBeFocused();
    await expect(submit).toBeEnabled();
    await checkA11y('Overlap ready to confirm');
    const confirmation = page.waitForRequest(
      (request) =>
        request.url().endsWith('/graphql') &&
        request.postDataJSON().operationName === 'PlanningCommitScheduleChanges',
    );
    const [request] = await Promise.all([confirmation, save(page)]);
    expect(request.postDataJSON().variables.input.reason).toBe(explanation);
    await planner.reload();
    await expect(block(planner, first)).toHaveAccessibleName(interval);
    await expect(block(planner, second)).toHaveAccessibleName(interval);
    await checkPlanner(planner, testInfo, 'Both overlapping jobs in the committed plan');
  } finally {
    await context.close();
  }
});
