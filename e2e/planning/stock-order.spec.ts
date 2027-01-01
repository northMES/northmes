// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import type { Page } from '@playwright/test';
import { expect, plant, test } from '../fixtures.ts';

async function findCreatedOrder(page: Page) {
  const confirmation = page.getByRole('banner').getByText(/^Order PO-\S+ was created\.$/);
  const number = (await confirmation.innerText()).split(' ')[1];
  if (!number) throw new Error('Missing stock order number');
  await page.getByRole('searchbox', { name: 'Search by order number' }).fill(number);
  await expect(page.getByText('Rows 1 to 1 of 1')).toBeVisible();
  return number;
}

test('a narrow release table keeps the middle of a wrapped order number clickable', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await page.setViewportSize({ width: 919, height: 850 });
  await signIn(planningLinks.release({ plant }).href);
  const link = page.getByRole('link', { name: 'DEV-1001', exact: true });
  await expect(link).toBeVisible();
  await checkA11y('Narrow release table');
  const inspect = page.getByRole('button', { name: /Inspect order DEV-1001/ });
  await inspect.press('Enter');
  const panel = page.getByRole('region', { name: 'Selected order' });
  await expect(panel.getByRole('heading')).toBeFocused();
  await panel.getByRole('button', { name: 'Back to list' }).click();
  await expect(inspect).toBeFocused();
  await page.getByRole('button', { name: 'Hide details' }).click();
  await expect(panel).toBeHidden();
  await checkA11y('Release table with details hidden');
  await link.scrollIntoViewIfNeeded();
  const lines = await link.evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return new Set(Array.from(text.getClientRects(), (rect) => rect.top)).size;
  });
  expect(lines).toBeGreaterThan(1);
  const box = await link.boundingBox();
  if (!box) throw new Error('Missing order number');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('heading', { name: 'Order DEV-1001', exact: true })).toBeVisible();
  await checkA11y('Order opened from the narrow release table');
});

test('#1362 release orders keep keyboard focus visible and scroll at 320 px', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await page.setViewportSize({ width: 320, height: 850 });
  await signIn(planningLinks.release({ plant }).href);
  const orders = page.getByRole('region', { name: 'Production orders, scrolls sideways' });
  await page.getByRole('link', { name: 'DEV-1001', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(orders).toBeFocused();
  // The rounded table frame clips any outline outside the scrolling region.
  const ring = await orders.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: parseFloat(style.outlineWidth), offset: parseFloat(style.outlineOffset) };
  });
  expect(ring.width).toBeGreaterThan(0);
  expect(ring.offset + ring.width).toBeLessThanOrEqual(0);
  const before = await orders.evaluate((el) => el.scrollLeft);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => orders.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
  await checkA11y('Release orders scrolled by keyboard at 320 px');
});

test('correct a duplicate stock order number without reentering the quantity', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Article', { exact: true })
    .selectOption({ label: 'BR-140, Wall bracket' });
  const quantity = dialog.getByLabel('Quantity', { exact: true });
  await quantity.fill('10');
  await dialog.getByLabel('Deadline date', { exact: true }).fill('2029-03-01');
  const number = dialog.getByLabel(/^Order number/);
  await number.fill('DEV-1001');
  const create = dialog.getByRole('button', { name: 'Create order' });
  await create.press('Enter');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByText(/Enter a different number/)).toBeVisible();
  await expect(quantity).toHaveValue('10');
  await checkA11y('Duplicate stock order number');
  await number.fill('');
  await create.press('Enter');
  const saved = await findCreatedOrder(page);
  await page.reload();
  await expect(page.getByRole('link', { name: saved, exact: true })).toBeVisible();
  await checkA11y('Stock order after correcting a duplicate number');
});

test('#1068 reconcile an internal error after commit on close and reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.release({ plant }).href);
  await page.getByRole('searchbox', { name: 'Search by order number' }).fill('NO-MATCH');
  await expect(page.getByText('No matching production orders')).toBeVisible();
  await checkA11y('Release orders with no matches');
  let number = '';
  await page.route('**/graphql', async (route) => {
    if (route.request().postDataJSON().operationName !== 'PlanningCreateProductionOrder')
      return route.fallback();
    const response = await route.fetch();
    number = (await response.json()).data.planningCreateProductionOrder.number;
    await route.fulfill({
      json: {
        errors: [
          {
            message: 'Internal error',
            extensions: { code: 'INTERNAL_SERVER_ERROR', errorCode: 'core.internal' },
          },
        ],
      },
    });
  });
  await page.getByRole('button', { name: 'New stock order' }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Article', { exact: true })
    .selectOption({ label: 'BR-140, Wall bracket' });
  await dialog.getByLabel('Quantity', { exact: true }).fill('10');
  await dialog.getByLabel('Deadline date', { exact: true }).fill('2029-03-01');
  await dialog.getByRole('button', { name: 'Create order' }).click();
  await expect(dialog.getByText(/Could not confirm creation/)).toBeVisible();
  await checkA11y('Unconfirmed stock order');
  await dialog.getByRole('button', { name: 'Cancel' }).press('Enter');
  const confirmation = page.getByRole('banner').getByText(`Order ${number} was created.`);
  await expect(confirmation).toBeVisible();
  await expect(page.getByText('No matching production orders')).toBeVisible();
  await checkA11y('Recovered stock order outside the current search');
  await expect(page.getByRole('button', { name: 'Dismiss confirmation' })).toBeFocused();
  await page.reload();
  await expect(confirmation).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search by order number' })).toHaveValue(
    'NO-MATCH',
  );
  await expect(page.getByText('No matching production orders')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New stock order' })).toHaveCount(0);
  await checkA11y('Recovered stock order');
  await page.getByRole('button', { name: 'Dismiss confirmation' }).press('Enter');
  await expect(page.getByRole('button', { name: 'New stock order' })).toBeFocused();
  await page.getByRole('searchbox', { name: 'Search by order number' }).fill(number);
  await expect(page.getByRole('row').filter({ hasText: number })).toHaveCount(1);
});

for (const [outcome, moveFocus] of [
  ['missing', false],
  ['failed', false],
  ['missing', true],
  ['failed', true],
  ['found', true],
] as const) {
  const action = moveFocus ? 'keep focus in search' : 'return focus to Retry stock order';
  test(`#77 ${action} after a ${outcome} lookup`, async ({ page, signIn, checkA11y }) => {
    await signIn(planningLinks.release({ plant }).href);
    const lookup = Promise.withResolvers<void>();
    await page.route('**/graphql', async (route) => {
      const { operationName } = route.request().postDataJSON();
      if (operationName === 'PlanningCreateProductionOrder') {
        if (outcome === 'found') await route.fetch();
        return route.abort();
      }
      if (operationName === 'PendingStockOrder') {
        await lookup.promise;
        if (outcome === 'failed') return route.abort();
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: 'New stock order' }).press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Article', { exact: true })
      .selectOption({ label: 'BR-140, Wall bracket' });
    await dialog.getByLabel('Quantity', { exact: true }).fill('10');
    await dialog.getByLabel('Deadline date', { exact: true }).fill('2029-03-01');
    await dialog.getByRole('button', { name: 'Create order' }).press('Enter');
    await expect(dialog.getByText(/Could not confirm creation/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).press('Enter');
    const retry = page.getByRole('button', { name: 'Retry stock order' });
    const search = page.getByRole('searchbox', { name: 'Search by order number' });
    try {
      await expect(retry).toBeDisabled();
      await expect(dialog).toBeHidden();
      await expect(retry).toBeFocused();
      await expect(page.getByRole('table', { name: 'Production orders' })).not.toHaveAttribute(
        'aria-busy',
        'true',
      );
      if (moveFocus) {
        await search.click();
        await expect(search).toBeFocused();
      }
      await checkA11y(`Waiting for ${outcome} stock order lookup, ${action}`, { busy: true });
    } finally {
      lookup.resolve();
    }
    if (outcome === 'found')
      await expect(page.getByRole('button', { name: 'Dismiss confirmation' })).toBeVisible();
    else await expect(retry).toBeEnabled();
    if (outcome === 'failed')
      await expect(
        page.getByRole('banner').getByText(/Retry with the original details/),
      ).toBeVisible();
    await expect(moveFocus ? search : retry).toBeFocused();
    await checkA11y(`${action} after ${outcome} stock order lookup`);
  });
}

test('#1068 retry the same ID after a request never reached the plant', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const attempts: string[] = [];
  await signIn(planningLinks.release({ plant }).href);
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON();
    if (body.operationName === 'PlanningCreateProductionOrder') {
      attempts.push(body.variables.input.id);
      if (attempts.length === 1) return route.abort();
    }
    return route.fallback();
  });
  const submit = async () => {
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Article', { exact: true })
      .selectOption({ label: 'BR-140, Wall bracket' });
    await dialog.getByLabel('Quantity', { exact: true }).fill('20');
    await dialog.getByLabel('Deadline date', { exact: true }).fill('2029-03-02');
    await dialog.getByRole('button', { name: 'Create order' }).click();
  };
  await page.getByRole('button', { name: 'New stock order' }).click();
  await submit();
  await expect(page.getByRole('dialog').getByText(/Could not confirm creation/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Retry stock order' })).toBeVisible();
  await checkA11y('Unconfirmed request after reload');
  await page.getByRole('button', { name: 'Retry stock order' }).click();
  await expect(page.getByText(/A previous attempt is unconfirmed/)).toBeVisible();
  await submit();
  await findCreatedOrder(page);
  await expect(page.getByRole('row').filter({ hasText: '2029-03-02' })).toHaveCount(1);
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'New stock order' })).toBeVisible();
});

test('ADR0096 a stock order keeps its priority and midnight edit across release and reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  await page.getByLabel('Article', { exact: true }).selectOption({ label: 'BR-140, Wall bracket' });
  await page.getByLabel('Quantity', { exact: true }).fill('12.5');
  await page.getByLabel('Deadline date', { exact: true }).fill('2028-02-29');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(/^Deadline time/)).toBeFocused();
  await page.keyboard.press('Tab');
  const priority = page.getByLabel(/^Priority/);
  await expect(priority).toBeFocused();
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('Enter a whole number from 1 to 9999');
  await checkA11y('Invalid stock order priority');
  await priority.press('Backspace');
  await page.keyboard.type('17');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('Stock order from an assigned article');
  await page.keyboard.press('Enter');
  const number = await findCreatedOrder(page);
  const row = page.getByRole('row').filter({ hasText: '2028-02-29 Start of day, 00:00 (default)' });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole('cell').first()).toHaveText(number);
  await checkA11y('Stock order awaiting release');
  await row.getByRole('button', { name: `Edit deadline for order ${number}` }).click();
  await page.getByLabel(/^Deadline time/).fill('00:00');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('Explicit midnight at the plant');
  await page.getByRole('button', { name: 'Save deadline' }).click();
  const saved = page.getByRole('row').filter({ hasText: number });
  await expect(saved).toContainText('2028-02-29 00:00');
  // The row updates while the closing deadline dialog still blocks clicks.
  await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0);
  await saved.getByRole('button', { name: `Release order ${number}` }).click();
  await expect(saved).toContainText('Released');
  await page.reload();
  await page.getByRole('searchbox', { name: 'Search by order number' }).fill(number);
  await expect(saved).toContainText('Released');
  await expect(saved).toContainText('2028-02-29 00:00');
  await checkA11y('Reloaded stock order with saved operations');
  await saved.getByRole('link', { name: number }).press('Enter');
  await expect(page.getByRole('heading', { name: `Order ${number}`, exact: true })).toBeVisible();
  await expect(page.getByText('2028-02-29 00:00')).toBeVisible();
  await expect(page.getByText('Priority', { exact: true })).toBeVisible();
  await expect(page.getByText('17', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Released jobs' })).toContainText(`${number}.`);
  await expect(page.getByText(/Showing fixture/)).toHaveCount(0);
  await checkA11y('Saved production order details');
  await expect(page.getByText('Unknown', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('17', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Released jobs' })).toContainText(`${number}.`);
  await page.getByRole('link', { name: 'Back to Release orders' }).click();
  await page.getByRole('searchbox', { name: 'Search by order number' }).fill(number);
  await expect(saved).toContainText('Released');
});
