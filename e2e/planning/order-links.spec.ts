// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';

// Keep this test's first calendar separate from the other plant setup scenarios.
test.use({ plugins: [] });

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
  await links.getByRole('searchbox', { name: 'Search parent orders' }).fill('DEV-1001');
  await expect(links.getByRole('option')).toHaveCount(2);
  await links
    .getByRole('combobox', { name: 'Parent order' })
    .selectOption({ label: 'DEV-1001 (019a0000-0000-7000-8000-0000000b0001)' });
  await checkA11y('Search results for a parent order');
  await links.getByRole('button', { name: 'Link parent' }).click();
  const parent = links.getByRole('link', { name: 'DEV-1001' });
  await expect(parent).toBeVisible();
  await expect(page.locator('#announcer-polite')).toHaveText('Parent order linked.');
  await page.reload();
  await expect(parent).toBeVisible();
  await checkA11y('Linked child order');
  const childUrl = page.url();
  await page.goto(planningLinks.gantt({ plant }, { source: 'plant' }).href);
  await expect(page.getByRole('heading', { name: 'Confirm plant working hours' })).toBeVisible();
  await checkA11y('Calendar before linked orders');
  await fillFirstCalendar(page);
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  const gantt = page.getByRole('treegrid');
  const reference = gantt.getByRole('button', { name: 'Go to order DEV-1004' });
  const actual = gantt.getByRole('row').filter({ hasText: 'child of DEV-1001' });
  await expect(reference).toBeVisible();
  await checkA11y('Linked orders with a Gantt reference');
  await gantt.getByRole('button', { name: 'Name', exact: true }).click();
  await gantt.getByRole('button', { name: 'Name', exact: true }).click();
  await gantt
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Go to order DEV-1004' }) })
    .press('Enter');
  await expect(actual).toBeFocused();
  await expect(actual).toBeInViewport();
  await checkA11y('Gantt child reached from its sorted reference');
  await page.getByRole('searchbox', { name: 'Filter orders' }).fill('DEV-1004');
  await expect(reference).toHaveCount(0);
  await expect(actual).toBeVisible();
  await checkA11y('Filtered Gantt with a parent outside the result');
  await page.goto(childUrl);
  await parent.click();
  const child = links.getByRole('link', { name: 'DEV-1004' });
  await expect(child).toBeVisible();
  await expect(links.getByRole('option', { name: 'DEV-1002' })).toBeAttached();
  await expect(links.getByRole('option', { name: 'DEV-1004' })).toHaveCount(0);
  await checkA11y('Parent with a child order');
  await child.click();
  await links
    .getByRole('combobox', { name: 'Parent order' })
    .selectOption({ label: 'DEV-1002 (019a0000-0000-7000-8000-0000000b0002)' });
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
