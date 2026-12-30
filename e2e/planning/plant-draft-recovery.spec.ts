// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import type { BrowserContext, Page } from '@playwright/test';
import { devUsers } from '../../scripts/stack/seed.mjs';
import { checkA11y as checkPlanner } from '../a11y.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { addPressOperation, assignPress, createPressOrder } from './plant-order.ts';

// Keep this calendar separate from the specs that expect an unconfigured plant.
test.use({ plugins: [], actionTimeout: 10000 });

async function prepareBoard(page: Page, code: string, orders: string[], machineCount = 1) {
  await addPressOperation(page);
  for (let i = 0; i < machineCount; i++) await assignPress(page, code);
  for (const number of orders) {
    const { row } = await createPressOrder(page, code, number);
    await row.getByRole('button', { name: `Release order ${number}` }).press('Enter');
    await expect(row).toContainText('Released');
  }
  const tuesday = new Date();
  tuesday.setUTCDate(tuesday.getUTCDate() + 9 - tuesday.getUTCDay());
  const from = tuesday.toISOString().slice(0, 10);
  const href = planningLinks.board({ plant }, { source: 'plant', zoom: 'day', from }).href;
  await page.goto(href);
  const calendar = page.getByRole('heading', { name: 'Confirm plant working hours' });
  await expect(calendar.or(page.getByRole('grid', { name: /board/ }))).toBeVisible();
  if (await calendar.isVisible()) {
    await page.getByLabel('Time zone', { exact: true }).fill('Europe/Stockholm');
    await page.getByRole('button', { name: 'Save plant calendar' }).press('Enter');
  }
  return { href, from };
}

function block(page: Page, order: string) {
  // Overlapping jobs also name each other in their conflict descriptions.
  return page.getByRole('gridcell', { name: new RegExp(`^${order}\\.10 `) });
}

async function openPlanner(context: BrowserContext, href: string) {
  const planner = await context.newPage();
  await planner.goto(href);
  await planner.getByLabel('Email').fill(devUsers.planner.email);
  await planner.getByLabel('Password', { exact: true }).fill(devUsers.planner.password);
  await planner.getByRole('button', { name: 'Sign in' }).press('Enter');
  return planner;
}

async function openMove(page: Page, order: string, start: string) {
  const job = block(page, order);
  await job.press('Shift+F10');
  const action = page.getByRole('menuitem', { name: 'Move', exact: true });
  await expect(action).toBeEnabled();
  await action.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Move/ });
  await dialog.getByLabel(/^Start, plant time/).fill(start);
  return dialog;
}

async function move(page: Page, order: string, start: string, beforeSubmit?: () => Promise<void>) {
  const dialog = await openMove(page, order, start);
  await beforeSubmit?.();
  const submit = dialog.getByRole('button', { name: 'Move', exact: true });
  await expect(submit).toBeEnabled();
  await submit.press('Enter');
  await expect(block(page, order)).toBeFocused();
}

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

async function openDraft(page: Page) {
  await page.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
  const drawer = page.getByRole('dialog', { name: /My draft/ });
  await expect(drawer).toContainText('Ready to save');
  await expect(drawer.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  return drawer;
}

async function save(page: Page) {
  const submit = page.getByRole('button', { name: 'Save changes' });
  await submit.focus();
  await expect(submit).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: /My draft/ })).toBeHidden();
  await expect(page.getByText(/Saved times for revision/)).toBeVisible();
}

async function takeReservation(page: Page, order: string) {
  await page.reload();
  await block(page, order).press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Break soft lock' }).press('Enter');
  const transfer = page.getByRole('dialog', { name: `Break soft lock on ${order}` });
  await transfer.getByLabel('Reason').fill('Shift handover');
  await transfer.getByRole('button', { name: 'Transfer reservation' }).press('Enter');
  await expect(transfer).toBeHidden();
}

test('#95 review a stale split after another planner places the job', async ({
  page,
  browser,
  baseURL,
  newArticle,
  checkA11y,
}, testInfo) => {
  const order = uniqueCode('SPLIT');
  const { href, from } = await prepareBoard(page, (await newArticle()).code, [order]);
  const context = await browser.newContext({ baseURL });
  try {
    const planner = await openPlanner(context, href);
    await block(planner, order).press('Enter');
    await planner.getByRole('button', { name: `Actions for ${order}.10` }).press('Enter');
    await planner.getByRole('menuitem', { name: 'Split', exact: true }).press('Enter');
    const split = planner.getByRole('dialog', { name: `Split job ${order}.10` });
    await split.getByLabel('Quantity for new job').fill('30');
    const add = split.getByRole('button', { name: 'Add to draft' });
    await expect(add).toBeEnabled();
    await add.press('Enter');
    await expect(split).toBeHidden();
    await planner.keyboard.press('Escape');
    const drawer = await openDraft(planner);
    await takeReservation(page, order);
    await expect(drawer).toContainText('Reserved by Dev admin');
    await checkPlanner(planner, testInfo, 'Split after reservation transfer');
    await move(page, order, `${from} 10:00`);
    await openDraft(page);
    await save(page);
    await planner.goto(href);
    await planner.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
    const splits = drawer.getByRole('list', { name: 'Job splits' });
    await expect(splits).toContainText('STALE');
    await expect(splits).toContainText(
      /Planned quantity: 120(?:\.0+)?\. Remaining after split: 90\./,
    );
    await expect(drawer.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(drawer).toHaveCSS('opacity', '1');
    await checkPlanner(planner, testInfo, 'Stale split with reviewed quantities');
    const reapply = splits.getByRole('button', { name: `Reapply split of ${order}.10` });
    await expect(reapply).toBeEnabled();
    await reapply.focus();
    await expect(reapply).toBeFocused();
    await planner.keyboard.press('Enter');
    await expect(splits).toContainText('Ready to save');
    await checkPlanner(planner, testInfo, 'Reapplied split before Save');
    await save(planner);
    await page.reload();
    await expect(block(page, order)).toHaveAccessibleName(/10:00 to Tue .* 10:45/);
    await expect(
      page
        .getByRole('row', { name: /^Not placed/ })
        .getByRole('gridcell', { name: `${order}.10.2` }),
    ).toBeVisible();
    await checkA11y('Reapplied split with the remaining job on the saved machine');
  } finally {
    await context.close();
  }
});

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
    await expect(block(page, order)).toHaveAccessibleName(/10:00 to Tue .* 11:00/);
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
    await expect(block(page, order)).toHaveAccessibleName(/08:00 to Tue .* 09:00/);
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

test('DR2 a confirmed conflict saves with its reason', async ({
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
    const interval = /Bench, Tue .* 10:00 to Tue .* 11:00/;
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

    await planner.reload();
    await expect(block(planner, first)).toHaveAccessibleName(interval);
    const waiting = planner.getByRole('row', { name: /^Not placed/ });
    await expect(waiting.getByRole('gridcell', { name: `${second}.10` })).toBeVisible();
    await checkPlanner(planner, testInfo, 'Unconfirmed overlap stays private');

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
