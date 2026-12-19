// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test('orders entered before and after a planning rule change stay on the Gantt', async ({
  page,
  signIn,
  checkA11y,
}) => {
  // Both stores are in memory. Change routes in the same tab, as in board-fields.axe.spec.ts.
  const open = (href: string) =>
    page.evaluate((path) => {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, href);
  const form = planningLinks.orders.new({ plant }).href;
  const order = (number: string) =>
    planningLinks.orders.order({ plant, orderId: `po-${number}` }).href;
  const verify = async (number: string, time: string) => {
    await expect(page.getByRole('heading', { level: 1, name: `Order ${number}` })).toBeVisible();
    await expect(
      page.getByText(`Gear blank 32, 400 pcs, deadline Fri 27 Nov ${time}`),
    ).toBeVisible();
    const jobs = page.getByRole('table', { name: /Job orders/ });
    await expect(jobs).toContainText(`${number}.10`);
    await expect(jobs).toContainText(`${number}.20`);
  };
  const create = async (number: string, expected: string, time?: string) => {
    await page.getByLabel('Article', { exact: true }).selectOption({ label: 'Gear blank 32' });
    await page.getByRole('textbox', { name: /^Quantity/ }).fill('400');
    await page.getByRole('textbox', { name: /^Deadline date/ }).fill('2026-11-27');
    if (time) await page.getByRole('textbox', { name: /^Deadline time/ }).fill(time);
    await page.getByRole('button', { name: 'Create order' }).click();
    await verify(number, expected);
    await checkA11y(`Order ${number} at creation`);
  };
  await signIn(form);
  await create('N-1007', '15:00');
  await open(form);
  await create('N-1008', '12:30', '12:30');
  await open(`${planningLinks.settings.rules({ plant }).href}?preview=g1`);
  const deadline = page.getByRole('region', {
    name: 'Deadline time when the ERP sends a date only',
  });
  await deadline.getByRole('radio', { name: 'Use the company value' }).click();
  await page.getByRole('button', { name: 'Save planning rules' }).click();
  await expect(page.locator('form').getByText('Planning rules saved.')).toBeVisible();
  await checkA11y('Deadline inherited from company after order entry');

  await open(form);
  await create('N-1009', '00:00');
  await open(order('N-1008'));
  await verify('N-1008', '12:30');
  await open(order('N-1007'));
  await verify('N-1007', '00:00');
  await checkA11y('Existing order after deadline rule change');
  await page.getByRole('link', { name: 'Zoom to order on the Gantt' }).click();
  const row = page.getByRole('row', { name: /^Not placed/ });
  for (const number of ['N-1007', 'N-1008', 'N-1009']) {
    await expect(row).toContainText(`${number}.10`);
    await expect(row).toContainText(`${number}.20`);
  }
  await checkA11y('Orders on both sides of a deadline rule change');
});
