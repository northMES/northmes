// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { includeFirstCalendarChange } from './calendar-frame.ts';

test.use({ plugins: [], actionTimeout: 12000 });

test('#1168 split a released job by keyboard, restore the draft and save both quantities', async ({
  page,
  stack,
  signIn,
  checkA11y,
}) => {
  const number = uniqueCode('SPLIT');
  await signIn(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Article', { exact: true })
    .selectOption({ label: 'BR-140, Wall bracket' });
  await dialog.getByLabel('Quantity', { exact: true }).fill('120');
  await dialog.getByLabel('Deadline date').fill(`${new Date().getUTCFullYear() + 1}-04-04`);
  await dialog.getByLabel('Order number').fill(number);
  await dialog.getByRole('button', { name: 'Create order' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: number });
  await row.getByRole('button', { name: `Release order ${number}` }).click();
  await expect(row).toContainText('Released');
  const board = planningLinks.board({ plant }, { source: 'plant' }).href;
  await page.goto(board);
  await page.getByLabel('Time zone', { exact: true }).fill('Europe/Stockholm');
  await includeFirstCalendarChange(page, stack.firstCalendarPublished);
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  const source = `${number}.10`;
  await page.getByRole('gridcell', { name: `${source} BR-140` }).press('Enter');
  await page.getByRole('button', { name: `Actions for ${source}` }).press('Enter');
  await page.getByRole('menuitem', { name: 'Split', exact: true }).press('Enter');
  const split = page.getByRole('dialog', { name: `Split job ${source}` });
  await expect(split).toHaveCSS('opacity', '1');
  const amount = split.getByLabel('Quantity for new job');
  await amount.fill('120');
  await expect(split.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
  await checkA11y('Split with no remaining quantity');
  await amount.fill('12,5');
  await expect(split).toContainText('107,5');
  await checkA11y('Split with a positive remainder');
  await expect(split.getByRole('button', { name: 'Add to draft' })).toBeEnabled();
  await amount.press('Enter');
  await expect(split).toBeHidden();
  await page.keyboard.press('Escape');
  const draft = page.getByRole('button', { name: 'My draft, 1 change' });
  await expect(draft).toBeVisible();
  await expect(page.locator('main').getByText('Saving draft…', { exact: true })).toBeHidden();
  await page.goto(planningLinks.gantt({ plant }, { source: 'plant' }).href);
  await page.reload();
  await draft.press('Enter');
  await expect(dialog).toHaveCSS('opacity', '1');
  await expect(dialog).toContainText(`Split 12,5 from ${source}`);
  await checkA11y('Restored job split');
  const discard = dialog.getByRole('button', { name: `Discard split of ${source}`, exact: true });
  await discard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Undo' })).toBeFocused();
  await expect(dialog.getByText('No changes in your draft')).toBeVisible();
  await checkA11y('Empty draft after discarding a split');
  await page.keyboard.press('Enter');
  await expect(discard).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(discard).toBeFocused();
  await checkA11y('Split restored by Undo');
  await dialog.getByRole('button', { name: 'Save changes' }).press('Enter');
  await expect(dialog).toBeHidden();
  await page.goto(planningLinks.jobOrders({ plant }, { source: 'plant' }).href);
  await page.getByRole('searchbox', { name: 'Search job orders' }).fill(number);
  await expect(row.filter({ hasText: '107,5' })).toContainText(source);
  await expect(row.filter({ hasText: '12,5' })).toContainText('Not placed');
  await checkA11y('Saved split in plant jobs');
});
