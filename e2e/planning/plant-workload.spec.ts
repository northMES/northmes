// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { newGroup, newMachine } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';

test.use({ plugins: [], actionTimeout: 10000 });

test('GT5 read plant workload independently of the filtered job list', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const jobs = planningLinks.jobOrders({ plant }, { source: 'plant', q: 'nothing' }).href;
  const tab = page.getByRole('tab', { name: 'Workload' });
  let workloadReads = 0;
  page.on('request', (request) => {
    if (
      request.url().endsWith('/graphql') &&
      request.postDataJSON()?.operationName === 'PlanningWorkload'
    )
      workloadReads++;
  });
  await signIn(jobs);
  await tab.click();
  await expect(page.getByText('No plant calendar')).toBeVisible();
  await checkA11y('Workload before calendar setup');
  await page.goto(planningLinks.board({ plant }, { source: 'plant' }).href);
  await fillFirstCalendar(page);
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm plant working hours' })).toBeHidden();
  await page.goto(jobs);
  await expect(page.getByText('No job orders match these filters')).toBeVisible();
  expect(workloadReads).toBe(0);
  await checkA11y('No matching jobs with Workload available');
  const pending = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    if (route.request().postDataJSON().operationName === 'PlanningWorkload') await pending.promise;
    await route.fallback();
  });
  try {
    await tab.click();
    await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
    await checkA11y('Workload loading', { busy: true });
  } finally {
    pending.resolve();
  }
  await expect(page.getByText('No plannable machines')).toBeVisible();
  await checkA11y('Workload before adding machines');
  const group = uniqueCode('GROUP');
  const machine = uniqueCode('LATHE');
  await newGroup(page, plant, { code: group, name: 'Turning', scope: /^Plant A$/ });
  await newMachine(page, plant, { code: machine, name: 'Lathe', group: `Turning (${group})` });
  await page.goto(jobs);
  await tab.click();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page).toHaveURL(/week=/);
  await page.reload();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const table = page.getByRole('table', { name: 'Plant workload' });
  const days = table.getByRole('row').filter({ hasText: machine });
  await expect(days).toHaveCount(7);
  await expect(days.first()).toContainText('9 h');
  await expect(days.last()).toContainText('Closed');
  await checkA11y('Plant workload including idle and closed days');
  await page.getByRole('tab', { name: 'Jobs', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search job orders' })).toHaveValue('nothing');
});
