// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

test('DR7 link a plant order, follow the saved link in both directions and unlink', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.release({ plant }).href);
  await page.getByRole('link', { name: 'DEV-1004' }).click();
  const links = page.getByRole('region', { name: 'Order links' });
  await expect(links).toContainText('No parent');
  await checkA11y('Order without a parent');
  await links.getByLabel('Parent order').selectOption({ label: 'DEV-1001' });
  await links.getByRole('button', { name: 'Link parent' }).click();
  const parent = links.getByRole('link', { name: 'DEV-1001' });
  await expect(parent).toBeVisible();
  await page.reload();
  await expect(parent).toBeVisible();
  await checkA11y('Linked child order');
  await parent.click();
  const child = links.getByRole('link', { name: 'DEV-1004' });
  await expect(child).toBeVisible();
  await expect(links.getByRole('option', { name: 'DEV-1004' })).toHaveCount(0);
  await checkA11y('Parent with a child order');
  await child.click();
  await links.getByLabel('Parent order').selectOption({ label: 'DEV-1002' });
  await links.getByRole('button', { name: 'Change parent' }).click();
  await expect(links.getByRole('link', { name: 'DEV-1002' })).toBeVisible();
  await expect(parent).toHaveCount(0);
  await checkA11y('Order with a new parent');
  await links.getByRole('button', { name: 'Unlink parent' }).click();
  await expect(links).toContainText('No parent');
  await page.reload();
  await expect(links).toContainText('No parent');
  await checkA11y('Unlinked order');
});
