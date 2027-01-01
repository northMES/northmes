// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test.use({ volumeOrders: true });

test('E07-S08 live production order filters and selection survive reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  // Turn off the seeded plant's demo screen. All order reads go to the server.
  await page.route('**/api/v1/web/modules?*', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.plant.examples;
    await route.fulfill({ response, json });
  });
  const gate = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON();
    if (body.operationName === 'PlantProductionOrders' && body.variables.after) await gate.promise;
    await route.fallback();
  });
  await signIn(planningLinks.orders({ plant }).href);
  const table = page.getByRole('table', { name: 'Production orders' });
  try {
    await expect(table).toHaveAttribute('aria-busy', 'true');
    await checkA11y('Loading live production orders', { busy: true });
  } finally {
    gate.resolve();
  }
  await expect(page.getByText('Rows 1 to 12 of 1251')).toBeVisible({ timeout: 15000 });
  await checkA11y('Live production orders');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Rows 13 to 24 of 1251')).toBeVisible();
  const link = table.getByRole('link').nth(1);
  const href = await link.getAttribute('href');
  if (!href) throw new Error('Missing order link');
  await table
    .getByRole('button', { name: /Preview order/ })
    .nth(1)
    .click();
  const summary = page.getByRole('region', { name: 'Selected order' });
  const open = summary.getByRole('link', { name: 'Open order' });
  await expect(open).toHaveAttribute('href', href);
  await checkA11y('Live production order selection');
  await page.goBack();
  await expect(page.getByText('Rows 13 to 24 of 1251')).toBeVisible();
  await expect(open).toHaveAttribute(
    'href',
    (await table.getByRole('link').first().getAttribute('href')) ?? '',
  );
  await page.goForward();
  await expect(open).toHaveAttribute('href', href);
  await page.reload();
  await expect(open).toHaveAttribute('href', href, { timeout: 15000 });
  await page.getByRole('searchbox', { name: 'Search production orders' }).fill('VOL-PENDING');
  await expect(page.getByText('Rows 1 to 1 of 1')).toBeVisible();
  await page.reload();
  await expect(summary).toContainText('VOL-PENDING', { timeout: 15000 });
  await expect(summary).toContainText('Planned');
  await checkA11y('Filtered live production orders');
});
