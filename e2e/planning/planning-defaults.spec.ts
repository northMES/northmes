// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test('ADR0096 a stock order needs only an article, quantity and deadline date to reach the Gantt', async ({
  page,
  signIn,
  checkA11y,
}) => {
  // G1 supplies an active routing and the plant's end-of-shift deadline rule.
  await signIn(planningLinks.orders.new({ plant }).href);
  await page.getByLabel('Article', { exact: true }).selectOption({ label: 'Gear blank 32' });
  await page.getByRole('textbox', { name: /^Quantity/ }).fill('400');
  await page.getByRole('textbox', { name: /^Deadline date/ }).fill('2026-11-27');
  await checkA11y('Stock order with only required inputs');
  await page.getByRole('button', { name: 'Create order' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Order N-1007' })).toBeVisible();
  await expect(page.getByText('Gear blank 32, 400 pcs, deadline Fri 27 Nov 15:00')).toBeVisible();
  await checkA11y('Stock order with the plant deadline time');

  // Follow the link in the same tab because entered orders still live in memory.
  await page.getByRole('link', { name: 'Zoom to order on the Gantt' }).click();
  const unplaced = page.getByRole('row', { name: /^Not placed/ });
  await expect(unplaced).toContainText('N-1007.10');
  await expect(unplaced).toContainText('N-1007.20');
  await checkA11y('Stock order operations ready for placement');
});
