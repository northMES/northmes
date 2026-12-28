// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test('ADR0096 a stock order keeps its plant date and midnight edit across release and reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  await page.getByLabel('Article', { exact: true }).selectOption({ label: 'BR-140, Wall bracket' });
  await page.getByLabel('Quantity', { exact: true }).fill('12.5');
  await page.getByLabel('Deadline date', { exact: true }).fill('2028-02-29');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('Stock order from an assigned article');
  await page.getByRole('button', { name: 'Create order' }).click();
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
  await saved.getByRole('button', { name: `Release order ${number}` }).click();
  await expect(saved).toContainText('Released');
  await page.reload();
  await expect(saved).toContainText('Released');
  await expect(saved).toContainText('2028-02-29 00:00');
  await checkA11y('Reloaded stock order with saved operations');
  await saved.getByRole('link', { name: number }).click();
  await expect(page.getByRole('heading', { name: `Order ${number}`, exact: true })).toBeVisible();
  await expect(page.getByText('2028-02-29 00:00')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Released jobs' })).toContainText(`${number}.`);
  await expect(page.getByText(/Showing fixture/)).toHaveCount(0);
  await checkA11y('Saved production order details');
  await page.reload();
  await expect(page.getByRole('table', { name: 'Released jobs' })).toContainText(`${number}.`);
  await page.getByRole('link', { name: 'Back to Release orders' }).click();
  await expect(saved).toContainText('Released');
});
