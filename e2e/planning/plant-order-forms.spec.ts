// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { addPressOperation } from './plant-order.ts';

test('PO4 a stock order keeps its priority and edited deadline after reload', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const { code } = await newArticle();
  await addPressOperation(page);
  const number = uniqueCode('PO');
  await page.goto(planningLinks.orders({ plant }, { source: 'plant' }).href);
  await page.getByRole('link', { name: 'New production order' }).click();
  await expect(page.getByRole('heading', { name: 'Stock order' })).toBeVisible();
  await page
    .getByLabel('Article', { exact: true })
    .selectOption({ label: `${code}, Mounting plate` });
  await page.getByLabel('Quantity', { exact: true }).fill('120');
  const date = `${new Date().getUTCFullYear() + 1}-04-04`;
  await page.getByLabel('Deadline date', { exact: true }).fill(date);
  await page.getByLabel(/^Order number/).fill(number);
  await page.getByLabel(/^Priority/).fill('9');
  await checkA11y('New plant stock order');
  await page.getByRole('button', { name: 'Create order' }).click();
  const link = page.getByRole('link', { name: `Open order ${number}` });
  await expect(link).toBeVisible();
  await checkA11y('Stock order created');
  await link.click();
  await expect(page.getByRole('heading', { name: `Order ${number}` })).toBeVisible();
  await checkA11y('Newly created order details');
  await page.getByRole('link', { name: 'Edit order' }).click({ timeout: 5000 });
  await expect(page.getByText('Priority: 9 (read-only)')).toBeVisible();
  await checkA11y('Edit plant production order');
  await page.getByRole('button', { name: `Edit deadline for order ${number}` }).click();
  await page.getByLabel(/^Deadline time/).fill('13:00');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('Edit plant production order deadline');
  await page.getByRole('button', { name: 'Save deadline' }).click();
  await expect(page.getByText(`${date} 13:00`)).toBeVisible();
  await page.reload();
  await expect(page.getByText(`${date} 13:00`)).toBeVisible();
  await expect(page.getByText('Priority: 9 (read-only)')).toBeVisible();
  await checkA11y('Saved plant production order deadline');
});
