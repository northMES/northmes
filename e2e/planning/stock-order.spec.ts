// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test('#1068 reconcile an internal error after commit on close and reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.release({ plant }).href);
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
  await expect(page.getByText(`Order ${number} was created.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dismiss confirmation' })).toBeFocused();
  await page.reload();
  await expect(page.getByText(`Order ${number} was created.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'New stock order' })).toHaveCount(0);
  await checkA11y('Recovered stock order');
  await page.getByRole('button', { name: 'Dismiss confirmation' }).press('Enter');
  await expect(page.getByRole('button', { name: 'New stock order' })).toBeFocused();
  await expect(page.getByRole('row').filter({ hasText: number })).toHaveCount(1);
});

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
  await expect(page.getByText(/Could not confirm creation/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Retry stock order' })).toBeVisible();
  await checkA11y('Unconfirmed request after reload');
  await page.getByRole('button', { name: 'Retry stock order' }).click();
  await expect(page.getByText(/A previous attempt is unconfirmed/)).toBeVisible();
  await submit();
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
  const row = page.getByRole('row').filter({ hasText: '2028-02-29 Start of day, 00:00 (default)' });
  await expect(row).toHaveCount(1);
  const number = await row.getByRole('cell').first().innerText();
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
  await expect(saved).toContainText('Released');
});
