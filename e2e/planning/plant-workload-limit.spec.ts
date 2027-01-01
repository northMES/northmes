// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';

test.use({ plugins: [], volumeOrders: 'workload' });
test('GT5 recover from the plant workload limit by paging and selecting a machine', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.board({ plant }, { source: 'plant' }).href);
  await fillFirstCalendar(page);
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm plant working hours' })).toBeHidden();
  await page.goto(planningLinks.jobOrders({ plant }, { source: 'plant', tab: 'workload' }).href);
  await expect(page.getByText('Too much work to show in one week')).toBeVisible();
  await checkA11y('Workload above the machine limit');
  await page.getByRole('button', { name: 'Browse machines' }).press('Enter');
  const rows = page.getByRole('table', { name: 'Plant workload' }).locator('tbody tr');
  await expect(rows).toHaveCount(175);
  await expect(rows.first()).toContainText('M001');
  await checkA11y('Workload for the first page of machines');
  await page.getByRole('button', { name: 'Next machines' }).press('Enter');
  await expect(rows.first()).toContainText('M026');
  await page
    .getByRole('combobox', { name: 'Machine', exact: true })
    .selectOption({ label: 'M027' });
  await expect(rows).toHaveCount(7);
  await expect(rows.first()).toContainText('M027');
  await checkA11y('Workload for one selected machine');
  await page.getByRole('button', { name: 'Previous machines' }).press('Enter');
  await expect(rows).toHaveCount(175);
  await expect(rows.first()).toContainText('M001');
});
