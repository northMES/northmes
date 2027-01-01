// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { addPressOperation } from './plant-order.ts';

test('NO1 Back to a preview asks before discarding a live stock order', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  await newArticle();
  await addPressOperation(page);
  const live = planningLinks.orders.new({ plant }, { source: 'plant' }).href;
  await page.goto(`${live}&preview=loading`);
  const open = page.getByRole('link', { name: 'Open live stock order form' });
  await expect(open).toBeVisible();
  await checkA11y('Preview before live stock entry');
  await open.click();
  const quantity = page.getByLabel('Quantity', { exact: true });
  await quantity.fill('17');
  await page.goBack();
  const dialog = page.getByRole('alertdialog', { name: 'Leave without saving?' });
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Back from a dirty stock order');
  await dialog.getByRole('button', { name: 'Stay on page' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(live);
  await expect(quantity).toHaveValue('17');
  await page.goBack();
  await dialog.getByRole('button', { name: 'Leave page' }).click();
  await expect(open).toBeVisible();
});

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
  await expect(page.getByText('Priority: 9')).toBeVisible();
  await checkA11y('Edit plant production order');
  await page.getByRole('button', { name: `Edit deadline for order ${number}` }).click();
  await page.getByLabel(/^Deadline time/).fill('13:00');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('Edit plant production order deadline');
  await page.getByRole('button', { name: 'Save deadline' }).click();
  await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0);
  await expect(page.getByText(`${date} 13:00`)).toBeVisible();
  const edit = page.getByRole('button', { name: `Edit priority for order ${number}` });
  await edit.click();
  const priority = page.getByRole('textbox', { name: /^Priority/ });
  await expect(priority).toHaveValue('9');
  await priority.fill('9999');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('Edit plant production order priority');
  await page.getByRole('button', { name: 'Save priority' }).click();
  await expect(page.getByText('Priority: 9999')).toBeVisible();
  await page.reload();
  await expect(page.getByText(`${date} 13:00`)).toBeVisible();
  await expect(page.getByText('Priority: 9999')).toBeVisible();
  await checkA11y('Saved plant production order deadline and priority');
  await edit.click();
  await page.getByRole('button', { name: 'Clear priority' }).click();
  await expect(page.getByText('Priority: Unassigned')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Priority: Unassigned')).toBeVisible();
  await expect(page.getByText(`${date} 13:00`)).toBeVisible();
  await checkA11y('Cleared plant production order priority');
});
