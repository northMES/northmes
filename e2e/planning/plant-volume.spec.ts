// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test.use({ volumeOrders: true });

test('loads 1,250 saved orders and 5,000 unplaced jobs without exhausting the reader budget', async ({
  page,
  signIn,
  checkA11y,
}) => {
  test.slow();
  const limited: string[] = [];
  page.on('response', (response) => {
    if (response.status() === 429) limited.push(response.url());
  });
  await signIn(planningLinks.board({ plant }, { source: 'plant' }).href);
  await page.getByLabel('Time zone', { exact: true }).fill('Europe/Stockholm');
  const start = Date.now();
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  const row = page.getByRole('row', { name: /^Not placed/ });
  await expect(row.getByRole('gridcell')).toHaveCount(5000, { timeout: 60000 });
  console.log(`5,000 persisted jobs loaded in ${Date.now() - start} ms`);
  expect(limited).toEqual([]);
  await checkA11y('Full plant board with 5,000 unplaced jobs');
});
