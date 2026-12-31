// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { checkA11y as checkPlanner } from '../a11y.ts';
import { expect, test, uniqueCode } from '../fixtures.ts';
import {
  block,
  move,
  openDraft,
  openPlanner,
  prepareBoard,
  save,
  takeReservation,
} from './draft-planners.ts';

// Give the two-planner flow its own plant and GraphQL allowance.
test.use({ plugins: [], actionTimeout: 10000 });

test('#95 review a stale split after another planner places the job', async ({
  page,
  browser,
  baseURL,
  newArticle,
  checkA11y,
}, testInfo) => {
  const order = uniqueCode('SPLIT');
  const { href, from } = await prepareBoard(page, (await newArticle()).code, [order]);
  const context = await browser.newContext({ baseURL });
  try {
    const planner = await openPlanner(context, href);
    await block(planner, order).press('Enter');
    await planner.getByRole('button', { name: `Actions for ${order}.10` }).press('Enter');
    await planner.getByRole('menuitem', { name: 'Split', exact: true }).press('Enter');
    const split = planner.getByRole('dialog', { name: `Split job ${order}.10` });
    await split.getByLabel('Quantity for new job').fill('30');
    const add = split.getByRole('button', { name: 'Add to draft' });
    await expect(add).toBeEnabled();
    await add.press('Enter');
    await expect(split).toBeHidden();
    await planner.keyboard.press('Escape');
    const drawer = await openDraft(planner);
    await takeReservation(page, order);
    await expect(drawer).toContainText('Reserved by Dev admin');
    await checkPlanner(planner, testInfo, 'Split after reservation transfer');
    await move(page, order, `${from} 10:00`);
    await openDraft(page);
    await save(page);
    await planner.goto(href);
    await planner.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
    const splits = drawer.getByRole('list', { name: 'Job splits' });
    await expect(splits).toContainText('STALE');
    await expect(splits).toContainText(
      /Planned quantity: 120(?:\.0+)?\. Remaining after split: 90\./,
    );
    await expect(drawer.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(drawer).toHaveCSS('opacity', '1');
    await checkPlanner(planner, testInfo, 'Stale split with reviewed quantities');
    const reapply = splits.getByRole('button', { name: `Reapply split of ${order}.10` });
    await expect(reapply).toBeEnabled();
    await reapply.focus();
    await expect(reapply).toBeFocused();
    await planner.keyboard.press('Enter');
    await expect(splits).toContainText('Ready to save');
    await checkPlanner(planner, testInfo, 'Reapplied split before Save');
    await save(planner);
    await page.reload();
    await expect(block(page, order)).toHaveAccessibleName(
      new RegExp(`${from} 10:00( CES?T)? to ${from} 10:45`),
    );
    await expect(
      page
        .getByRole('row', { name: /^Not placed/ })
        .getByRole('gridcell', { name: `${order}.10.2` }),
    ).toBeVisible();
    await checkA11y('Reapplied split with the remaining job on the saved machine');
  } finally {
    await context.close();
  }
});
