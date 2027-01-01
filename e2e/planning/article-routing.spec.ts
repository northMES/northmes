// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { devUsers } from '../../scripts/stack/seed.mjs';
import { expect, plant, test } from '../fixtures.ts';

test('ADR0021 a planner can open the routing by keyboard at 320 px in forced colors without horizontal scrolling', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(`${coreLinks.articles({ plant }).href}?q=HG-520`, devUsers.planner);
  const article = page.getByRole('link', { name: 'HG-520' });
  await expect(article).toBeVisible();
  await checkA11y('Planner article search at 320 px');
  await page.emulateMedia({ forcedColors: 'active' });
  await checkA11y('Planner article search at 320 px in forced colors');
  await article.click();
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Cabinet hinge 165 degrees Article HG-520',
      exact: true,
    }),
  ).toBeFocused();
  const routing = page.getByRole('link', { name: 'Open the routing of Cabinet hinge 165 degrees' });
  await expect(routing).toBeVisible();
  await routing.focus();
  await expect(routing).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await checkA11y('Planner article detail at 320 px in forced colors');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cabinet hinge 165 degrees' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Operation 10 Assembly' })).toBeVisible();
  await checkA11y('Planner routing at 320 px in forced colors');
});

test('ADR0096 add the first operation after article setup and read its entered rate', async ({
  page,
  newArticle,
  checkA11y,
}) => {
  await newArticle();
  const panel = page.getByRole('region', { name: 'Routing' });
  await expect(panel).toContainText('No routing is available');
  await checkA11y('Article without routing');
  await panel.getByRole('button', { name: 'Add operation' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Cycle unit').selectOption({ label: 'Pieces per hour' });
  await dialog.getByLabel('Cycle time or rate').fill('420');
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Operation before cancellation');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await panel.getByRole('button', { name: 'Add operation' }).click();
  await expect(dialog.getByLabel(/Seconds per cycle/)).toHaveValue('');
  await dialog.getByLabel('Operation name').fill('Drill');
  await dialog.getByLabel('Cycle time or rate').fill('420');
  await dialog.getByLabel('Cycle unit').selectOption({ label: 'Pieces per hour' });
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('First operation without machine overrides');
  await dialog.getByRole('button', { name: 'Save operation' }).click();
  await expect(panel).toContainText('1 operation.');
  await page.reload();
  await expect(panel).toContainText('1 operation.');
  await checkA11y('Article with a persisted operation');
  await panel.getByRole('link', { name: /Open the routing/ }).click();
  await expect(page.getByRole('heading', { name: 'Operation 10 Drill' })).toBeVisible();
  await expect(page.getByText(/entered as 420 pcs\/h/)).toBeVisible();
  await checkA11y('Routing with a saved operation and no machines');
});
