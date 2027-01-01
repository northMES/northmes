// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { devUsers } from '../../scripts/stack/seed.mjs';
import { expect, plant, test } from '../fixtures.ts';
import { includeFirstCalendarChange } from './calendar-frame.ts';

test.use({ volumeOrders: true });

test('ADR0091 group plant jobs and collapse a group spanning pages', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(planningLinks.jobOrders({ plant }, { source: 'plant' }).href);
  const table = page.getByRole('table', { name: 'Job orders' });
  await table.getByRole('button', { name: 'Group by' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Machine' })).toBeVisible();
  await checkA11y('Plant job grouping menu');
  await page.getByRole('menuitemradio', { name: 'Machine' }).click();
  await page.keyboard.press('Escape');
  const group = table.getByRole('button', { name: 'Not placed 5000 job orders' });
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  await expect(page).toHaveURL(/group=equipment/);
  await checkA11y('Plant jobs grouped by machine');
  const machine = table.getByRole('columnheader', { name: 'Machine', exact: true });
  await machine.getByRole('button').click();
  await expect(machine).toHaveAttribute('aria-sort', 'ascending');
  await checkA11y('Machine sort with machine grouping');
  await machine.getByRole('button').click();
  await expect(machine).toHaveAttribute('aria-sort', 'descending');
  await expect(page).toHaveURL(/sort=-machine/);
  await checkA11y('Descending machine sort with machine grouping');
  const end = table.getByRole('columnheader', { name: 'End', exact: true });
  await end.getByRole('button').click();
  await expect(end).toHaveAttribute('aria-sort', 'ascending');
  await expect(page).toHaveURL(/sort=end/);
  await checkA11y('End sort within machine groups');
  await group.click();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await checkA11y('Collapsed machine group');
  const gate = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    const request = route.request().postDataJSON();
    if (request.operationName === 'PlantJobPage' && request.variables.after) await gate.promise;
    return route.fallback();
  });
  try {
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(table).toHaveAttribute('aria-busy', 'true');
    await expect(table.getByRole('link')).toHaveCount(0);
    await checkA11y('Loading another page of a collapsed machine group', { busy: true });
  } finally {
    gate.resolve();
  }
  await expect(table).not.toHaveAttribute('aria-busy', 'true');
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await checkA11y('Collapsed machine group on the next page');
  await table.getByRole('button', { name: 'Group by: Machine' }).click();
  await page.getByRole('menuitemradio', { name: 'Start day' }).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/group=startDay/);
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  await expect(table.locator('tbody tr')).toHaveCount(26);
  await checkA11y('Plant jobs grouped by start day');
});

test('#77 page through release orders and find an order beyond the first page', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const gate = Promise.withResolvers<void>();
  const secondPage = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON();
    if (body.operationName === 'PlanningBoard') {
      await (body.variables.after ? secondPage : gate).promise;
    }
    return route.fallback();
  });
  await signIn(planningLinks.release({ plant }).href, devUsers.viewer);
  try {
    await expect(page.getByRole('table', { name: 'Production orders' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await checkA11y('Loading release orders', { busy: true });
  } finally {
    gate.resolve();
  }
  await expect(page.getByText('Rows 1 to 25 of 1251')).toBeVisible();
  await checkA11y('All plant production orders');
  const search = page.getByRole('searchbox', { name: 'Search by order number' });
  await search.fill('VOL-');
  await expect(page.getByRole('link', { name: 'DEV-1001', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'VOL-0001', exact: true })).toBeVisible();
  await checkA11y('Release orders first page');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const previous = page.getByRole('button', { name: 'Previous', exact: true });
  await next.press('Enter');
  try {
    await expect(next).toBeDisabled();
    await expect(previous).toBeDisabled();
    await expect(next).toBeFocused();
    await checkA11y('Release orders while paging', { busy: true });
  } finally {
    secondPage.resolve();
  }
  await expect(page.getByRole('link', { name: 'VOL-0026', exact: true })).toBeVisible();
  await expect(next).toBeEnabled();
  await expect(next).toBeFocused();
  await checkA11y('Release orders second page');
  const second = page.url();
  await page.reload();
  await expect(search).toHaveValue('VOL-');
  await expect(page.getByText(/^Rows 26 to 50 of /)).toBeVisible();
  await checkA11y('Reloaded release orders second page');
  await next.press('Enter');
  await expect(page.getByRole('link', { name: 'VOL-0051', exact: true })).toBeVisible();
  await checkA11y('Release orders third page');
  await previous.press('Enter');
  await expect(page.getByRole('link', { name: 'VOL-0026', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('before')).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('link', { name: 'VOL-0026', exact: true })).toBeVisible();
  await checkA11y('Release orders opened with a backward cursor');
  await next.press('Enter');
  await expect(page.getByRole('link', { name: 'VOL-0051', exact: true })).toBeVisible();
  await page.goto(second);
  await expect(page.getByRole('link', { name: 'VOL-0026', exact: true })).toBeVisible();
  await checkA11y('Shared release orders second page');
  await previous.press('Enter');
  await expect(page.getByRole('link', { name: 'VOL-0001', exact: true })).toBeVisible();
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(page.getByRole('link', { name: 'VOL-0026', exact: true })).toBeVisible();
  await search.fill('VOL-1000');
  await expect(page.getByText('Rows 1 to 1 of 1')).toBeVisible();
  await expect(page.getByRole('link', { name: 'VOL-1000', exact: true })).toBeVisible();
  await expect(search).toBeFocused();
  expect(new URL(page.url()).search).toBe('?q=VOL-1000');
  await checkA11y('Single matching production order');
  await page.goto(
    planningLinks.release({ plant }, { q: 'VOL-1000', page: '2', after: 'expired' }).href,
  );
  await expect(
    page.getByRole('heading', { name: 'This page of results is out of date' }),
  ).toBeVisible();
  await checkA11y('Release orders with a stale cursor');
  await page.getByRole('button', { name: 'Go to the first page' }).press('Enter');
  await expect(page.getByRole('link', { name: 'VOL-1000', exact: true })).toBeVisible();
  await expect(search).toBeFocused();
  await checkA11y('Release orders after cursor recovery');
});

test('#1112 retry access by keyboard and hear the filtered count', async ({
  page,
  signIn,
  checkA11y,
}) => {
  let first = true;
  await page.route('**/graphql', async (route) => {
    if (!first || route.request().postDataJSON().operationName !== 'PlantJobAccess')
      return route.fallback();
    first = false;
    return route.fulfill({
      json: {
        errors: [
          {
            message: 'Internal error',
            extensions: { code: 'INTERNAL_SERVER_ERROR', errorCode: 'core.internal' },
          },
        ],
      },
    });
  });
  await signIn(planningLinks.jobOrders({ plant }, { source: 'plant' }).href, devUsers.viewer);
  await expect(page.getByText('Could not load job orders')).toBeVisible();
  await checkA11y('Job list access request failed');
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Job orders', exact: true })).toBeFocused();
  const search = page.getByRole('searchbox', { name: 'Search job orders' });
  const spoken = page.locator('#announcer-polite');
  await search.fill('VOL-1000');
  await expect(spoken).toContainText('4 matching jobs');
  await checkA11y('Filtered job orders after access retry');
  await search.clear();
  await expect(spoken).toHaveText('5 000 matching jobs. Page 1.');
  let offline = true;
  await page.route('**/graphql', async (route) => {
    if (offline && route.request().postDataJSON().operationName === 'PlanningBoardChanges')
      return route.abort();
    return route.fallback();
  });
  await expect(spoken).toContainText('Live updates paused');
  await checkA11y('Job orders while live updates are paused');
  offline = false;
  await expect(spoken).toContainText('Live updates resumed');
});

test('#1112 a viewer can retry the saved list without machine or draft access', async ({
  page,
  signIn,
  checkA11y,
}) => {
  let first = true;
  const gate = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    if (!first || route.request().postDataJSON().operationName !== 'PlantJobPage')
      return route.fallback();
    first = false;
    await gate.promise;
    return route.fulfill({
      json: {
        errors: [
          {
            message: 'Internal error',
            extensions: { code: 'INTERNAL_SERVER_ERROR', errorCode: 'core.internal' },
          },
        ],
      },
    });
  });
  await signIn(
    planningLinks.jobOrders(
      { plant },
      { source: 'plant', sort: '-machine', page: '2', after: 'abc' },
    ).href,
    devUsers.viewer,
  );
  try {
    await expect(page.getByRole('searchbox', { name: 'Search job orders' })).toBeVisible();
    await expect(page.locator('main [aria-busy=true]').first()).toBeVisible();
    await checkA11y('Loading the plant job list', { busy: true });
  } finally {
    gate.resolve();
  }
  await expect(page.getByText('Could not load job orders')).toBeVisible();
  await checkA11y('Plant job list request failed');
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  const table = page.getByRole('table', { name: 'Job orders' });
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await expect(table.getByText(/My draft/)).toHaveCount(0);
  await expect(page.getByText(/include your draft/)).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Workload' })).toHaveCount(0);
  await expect(table.getByRole('link', { name: /^Move / })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Machine', exact: true })).toHaveCount(0);
  await expect(table.getByRole('columnheader', { name: 'Start' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await checkA11y('Read-only plant job list');
  await page.route('**/graphql', async (route) => {
    const request = route.request().postDataJSON();
    if (request.operationName !== 'PlantJobPage' || request.variables.sort[0].field !== 'DELAY')
      return route.fallback();
    return route.fulfill({
      json: {
        errors: [
          {
            message: 'Request refused',
            extensions: {
              code: 'BAD_USER_INPUT',
              errorCode: 'planning.job_order_limit',
            },
          },
        ],
      },
    });
  });
  await table.getByRole('button', { name: 'Saved plan', exact: true }).press('Enter');
  await expect(page.getByText(/Narrow the search to 5,000 production orders/)).toBeVisible();
  await checkA11y('Job order timing sort exceeds the order limit');
  await page.getByRole('button', { name: 'Reset job list' }).press('Enter');
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await expect(page).not.toHaveURL(/sort=/);
});

test('#94 a shared board table link keeps the saved job search through sorting and reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const table = page.getByRole('table', { name: 'Job orders' });
  await signIn(
    planningLinks.board({ plant }, { source: 'plant', view: 'table', q: 'VOL-1000' }).href,
    devUsers.viewer,
  );
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await table.getByRole('button', { name: 'Job', exact: true }).press('Enter');
  await expect(page).toHaveURL(/sort=job/);
  await expect(page).toHaveURL(/view=table/);
  await page.reload();
  await expect(table.getByRole('link', { name: 'VOL-1000.10' })).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await checkA11y('Shared plant board link in table view');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await expect(page).toHaveURL(/view=table/);
});

test('#1184 a large shared machine selection survives a table sort and a full reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const link = planningLinks.board({ plant }, { source: 'plant', view: 'table', q: 'VOL-1000' });
  await signIn(link.href);
  const table = page.getByRole('table', { name: 'Job orders' });
  await expect(table.locator('tbody tr')).toHaveCount(4);
  const ids = Array.from({ length: 500 }, () => crypto.randomUUID());
  const hash = `#job-filters=none,${ids.join(',')};`;
  await page.goto(link.href + hash);
  const remove = page.getByRole('button', { name: 'Remove the machine filter' });
  await expect(remove).toBeVisible();
  await table.getByRole('button', { name: 'Job', exact: true }).press('Enter');
  await expect(page).toHaveURL(/sort=job/);
  expect(new URL(page.url()).hash).toBe(hash);
  const restored = page.waitForRequest(
    (request) =>
      request.url().endsWith('/graphql') && request.postDataJSON().operationName === 'PlantJobPage',
  );
  await page.reload();
  expect((await restored).postDataJSON().variables.equipmentIds.sort()).toEqual(
    ['none', ...ids].sort(),
  );
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await expect(remove).toBeVisible();
  await checkA11y('Large shared machine selection after reload');
  await remove.click();
  await expect(page).not.toHaveURL(/job-filters=/);
});

test('loads 1,250 saved orders and 5,000 unplaced jobs without exhausting the reader budget', async ({
  page,
  stack,
  signIn,
  checkA11y,
}) => {
  test.slow();
  const limited: string[] = [];
  page.on('response', (response) => {
    if (response.status() === 429) limited.push(response.url());
  });
  const jobLimits: number[] = [];
  const assignmentLimits: number[] = [];
  const combinedReads: boolean[] = [];
  page.on('request', (request) => {
    if (!request.url().endsWith('/graphql')) return;
    const { operationName, variables } = request.postDataJSON();
    if (operationName === 'TimelineJobs') {
      jobLimits.push(variables.jobLimit);
      combinedReads.push(variables.showAssignments);
    }
    if (operationName === 'TimelineJobs' || operationName === 'TimelineAssignments')
      assignmentLimits.push(variables.assignmentLimit);
  });
  await signIn(planningLinks.board({ plant }, { source: 'plant' }).href);
  await page.getByLabel('Time zone', { exact: true }).fill('Europe/Stockholm');
  await includeFirstCalendarChange(page, stack.firstCalendarPublished);
  const start = Date.now();
  const firstBatch = page.waitForResponse(
    (response) =>
      response.url().endsWith('/graphql') &&
      response.request().postDataJSON().operationName === 'TimelineJobs' &&
      response.ok(),
  );
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  const row = page.getByRole('row', { name: /^Not placed/ });
  await expect(row.getByRole('gridcell')).toHaveCount(5000, { timeout: 60000 });
  // Count every attempt, including split reads and retries, even across a rate window.
  expect(jobLimits).toHaveLength(13);
  expect(jobLimits.reduce((sum, limit) => sum + limit, 0)).toBe(5000);
  expect(assignmentLimits).toHaveLength(13);
  expect(assignmentLimits.reduce((sum, limit) => sum + limit, 0)).toBeLessThanOrEqual(2500);
  console.log(`5,000 persisted jobs loaded in ${Date.now() - start} ms`);
  // Inject only the change notifications. The row, job and chunk requests
  // still run against the same plant and the same reader budget.
  const { id, productionOrderId } = (await (await firstBatch).json()).data.planningGanttJobs[0];
  let event = false;
  let revision = 0;
  const batches: string[][] = [];
  await page.route('**/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON();
    if (operationName === 'TimelineJobs') batches.push(variables.orderIds);
    if (operationName === 'PlanningBoardChanges') {
      const changedJobOrderIds = event ? [id] : [];
      if (event) revision++;
      event = false;
      return route.fulfill({
        json: {
          data: {
            planningBoardChanges: {
              __typename: 'PlanningBoardChange',
              cursor: revision ? `revision-${revision}` : variables.after,
              changedJobOrderIds,
            },
          },
        },
      });
    }
    return route.fallback();
  });
  for (let n = 1; n <= 3; n++) {
    event = true;
    await page.waitForResponse(
      (response) =>
        response.url().endsWith('/graphql') &&
        response.request().postDataJSON().operationName === 'TimelineJobs' &&
        response.ok(),
    );
    expect(batches).toHaveLength(n);
    expect(batches[n - 1]).toEqual([productionOrderId]);
  }
  expect(jobLimits).toHaveLength(16);
  expect(combinedReads.every(Boolean)).toBe(true);
  expect(jobLimits.reduce((sum, limit) => sum + limit, 0)).toBeLessThanOrEqual(5300);
  expect(assignmentLimits).toHaveLength(16);
  expect(assignmentLimits.slice(-3)).toEqual([1, 1, 1]);
  expect(assignmentLimits.reduce((sum, limit) => sum + limit, 0)).toBeLessThanOrEqual(2503);
  expect(limited).toEqual([]);
  await checkA11y('Full plant board with 5,000 unplaced jobs');
  await page.getByRole('link', { name: 'Plant job orders' }).click();
  const table = page.getByRole('table', { name: 'Job orders' });
  const links = table.getByRole('link');
  await expect(page.getByText('5 000 matching jobs', { exact: true })).toBeVisible();
  const machineFilter = page
    .getByRole('button', { name: 'Machine', exact: true })
    .and(page.locator('[aria-haspopup]'));
  await machineFilter.press('Enter');
  await expect(page.getByRole('menuitemcheckbox', { name: 'Not placed 5000' })).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
  await checkA11y('Machine counts across every page of the plant job list');
  await page.keyboard.press('Escape');
  await expect(table.locator('tbody tr')).toHaveCount(25);
  const first = await links.first().innerText();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(links.first()).not.toHaveText(first);
  await expect(page).toHaveURL(/after=/);
  await page.reload();
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await expect(links.first()).not.toHaveText(first);
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(links.first()).toHaveText(first);
  const started = Date.now();
  const timingPage = page.waitForResponse((response) => {
    if (!response.url().endsWith('/graphql')) return false;
    const request = response.request().postDataJSON();
    return request.operationName === 'PlantJobPage' && request.variables.sort[0].field === 'DELAY';
  });
  await table.getByRole('button', { name: 'Saved plan', exact: true }).press('Enter');
  await expect(table.getByRole('columnheader', { name: 'Saved plan' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  expect((await (await timingPage).json()).data.planningJobOrders.totalCount).toBe(5000);
  await expect(table).not.toHaveAttribute('aria-busy', 'true');
  await expect(table.locator('tbody tr')).toHaveCount(25);
  console.log(`5,000 jobs sorted by saved delay in ${Date.now() - started} ms`);
  await checkA11y('Full job list sorted by saved delay');
  await page.getByRole('searchbox', { name: 'Search job orders' }).fill('VOL-1000');
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Job', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Job', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(links.first()).toHaveText('VOL-1000.10');
  await machineFilter.press('Enter');
  await page.getByRole('menuitemcheckbox', { name: 'Not placed 4' }).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/equipment=none/);
  await checkA11y('Search and sort the saved plant job table');
  for (const [label, field, key] of [
    ['Deadline', 'DEADLINE', 'deadline'],
    ['Order end', 'PLANNED_END', 'plannedEnd'],
    ['Saved plan', 'DELAY', 'lateBy'],
  ] as const) {
    const header = table.getByRole('columnheader', { name: label, exact: true });
    const button = header.getByRole('button');
    const sorted = page.waitForResponse((response) => {
      if (!response.url().endsWith('/graphql')) return false;
      const request = response.request().postDataJSON();
      return request.operationName === 'PlantJobPage' && request.variables.sort[0].field === field;
    });
    await button.press('Enter');
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    await expect(page).toHaveURL(new RegExp(`sort=${key}`));
    expect((await (await sorted).json()).data.planningJobOrders.totalCount).toBe(4);
    await expect(button).toBeFocused();
  }
  await table.getByRole('button', { name: 'Saved plan', exact: true }).press('Space');
  await expect(page).toHaveURL(/sort=-lateBy/);
  await page.reload();
  await expect(table.getByRole('columnheader', { name: 'Saved plan' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await checkA11y('Saved plan sorted by delay after reload');
  expect(limited).toEqual([]);
});
