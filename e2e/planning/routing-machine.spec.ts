// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { newGroup, newMachine } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';

test('#68 assign a plant machine with inherited rates and keep it after reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const href = coreLinks.routings.routing({ plant, articleNumber: 'BR-140' }).href;
  const group = uniqueCode('GROUP');
  const code = uniqueCode('PRESS');
  await signIn(href);
  await expect(page.getByText('No active machines assigned at this plant.').first()).toBeVisible();
  await checkA11y('Routing before machine assignment');
  await newGroup(page, plant, { code: group, name: 'Assembly', scope: /^Plant A$/ });
  await newMachine(page, plant, { code, name: 'Bench', group: `Assembly (${group})` });
  await page.goto(href);
  const add = page.getByRole('button', { name: 'Assign machine to operation 10' });
  await add.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Machine', { exact: true }).selectOption({ label: `${code}, Bench` });
  await dialog.getByLabel('Use as default').check();
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Assign a machine at the current plant');
  await dialog.getByRole('button', { name: 'Assign machine' }).click();
  const row = page.getByRole('row').filter({ hasText: code });
  await expect(row).toContainText('Inherited:');
  await page.reload();
  await expect(row).toContainText('Yes');
  await checkA11y('Routing with an assigned machine');
  await add.click();
  await expect(
    dialog.getByText('No more active machines are available at this plant.'),
  ).toBeVisible();
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('All plant machines already assigned');
});
