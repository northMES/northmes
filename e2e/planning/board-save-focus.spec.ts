// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { block, move, openDraft, prepareBoard, save } from './draft-planners.ts';

test.use({ plugins: [], actionTimeout: 10000 });

for (const action of ['typing a filter', 'leaving the filter and returning']) {
  test(`#95 ${action} cancels focus restoration while Save refreshes the board`, async ({
    page,
    newArticle,
    checkA11y,
  }) => {
    const order = uniqueCode('FOCUS');
    const { from } = await prepareBoard(page, (await newArticle()).code, [order]);
    await move(page, order, `${from} 08:00`);
    await openDraft(page);
    const gate = Promise.withResolvers<void>();
    await page.route('**/graphql', async (route) => {
      const { operationName } = route.request().postDataJSON();
      if (operationName === 'PlanningBoardChanges' || operationName === 'TimelineChunk')
        await gate.promise;
      return route.fallback();
    });
    const filter = page.getByRole('searchbox', { name: 'Filter orders' });
    try {
      await save(page);
      await expect(filter).toBeFocused();
      if (action === 'typing a filter') {
        await filter.fill(order);
        await expect(page).toHaveURL(new RegExp(`q=${order}`));
      } else {
        await filter.press('Shift+Tab');
        await expect(page.getByRole('button', { name: 'Go to now' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(filter).toBeFocused();
      }
    } finally {
      gate.resolve();
    }
    await expect(block(page, order)).toHaveAccessibleName(/08:00 to Tue .* 09:00/);
    await checkA11y(`Saved job after ${action}`);
    await expect(filter).toBeFocused();
  });
}

test('#95 Save focuses the cluster containing the confirmed job even when it is second', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  const first = uniqueCode('FIRST');
  const second = uniqueCode('SECOND');
  const { from } = await prepareBoard(page, (await newArticle()).code, [first, second]);
  await move(page, first, `${from} 08:00`);
  await openDraft(page);
  await save(page);
  await expect(block(page, first)).toBeFocused();
  await move(page, second, `${from} 09:00`);
  await openDraft(page);
  await page.goto(planningLinks.board({ plant }, { source: 'plant', zoom: 'quarter', from }).href);
  const cluster = page.getByRole('gridcell', { name: /^2 jobs, Tue .* 08:00 to Tue .* 10:00/ });
  await expect(cluster).toHaveAccessibleName(/1 changed in your draft/);
  await openDraft(page);
  await save(page);
  await expect(cluster).toBeFocused();
  await checkA11y('Committed job in a focused cluster');
});
