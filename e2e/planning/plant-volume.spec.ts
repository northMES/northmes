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
  const firstBatch = page.waitForResponse(
    (response) =>
      response.url().endsWith('/graphql') &&
      response.request().postDataJSON().operationName === 'TimelineJobs' &&
      response.ok(),
  );
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  const row = page.getByRole('row', { name: /^Not placed/ });
  await expect(row.getByRole('gridcell')).toHaveCount(5000, { timeout: 60000 });
  console.log(`5,000 persisted jobs loaded in ${Date.now() - start} ms`);
  // Inject only the change notifications. The row, job and chunk requests
  // still run against the same plant and the same reader budget.
  const { id, productionOrderId } = (await (await firstBatch).json()).data.planningGanttJobs[0];
  let event = false;
  const batches: string[][] = [];
  await page.route('**/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON();
    if (operationName === 'TimelineJobs') batches.push(variables.orderIds);
    if (operationName === 'PlanningBoardChanges' && event) {
      event = false;
      return route.fulfill({
        json: {
          data: {
            planningBoardChanges: {
              __typename: 'PlanningBoardChange',
              cursor: variables.after,
              changedJobOrderIds: [id],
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
  expect(limited).toEqual([]);
  await checkA11y('Full plant board with 5,000 unplaced jobs');
});
