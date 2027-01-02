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
  const ready = Promise.withResolvers<void>();
  const sent: unknown[] = [];
  await page.route('**/graphql', async (route) => {
    const { operationName, variables } = route.request().postDataJSON();
    if (operationName === 'CoreEquipmentList') await ready.promise;
    if (operationName === 'CoreAddOperationEquipment') {
      sent.push(variables);
      if (sent.length === 1)
        return route.fulfill({ json: { errors: [{ message: 'Choose another default.' }] } });
      if (sent.length === 2 || sent.length === 4) {
        const reply = await route.fetch();
        expect((await reply.json()).data.coreAddOperationEquipment.id).toBeTruthy();
        return route.abort();
      }
    }
    return route.fallback();
  });
  await add.press('Enter');
  const dialog = page.getByRole('dialog');
  try {
    await expect(dialog.getByText('Loading machines…')).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    await checkA11y('Loading machines for a routing');
  } finally {
    ready.resolve();
  }
  await dialog.getByLabel('Machine', { exact: true }).selectOption({ label: `${code}, Bench` });
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Assign a machine at the current plant');
  await dialog.getByRole('button', { name: 'Assign machine' }).click();
  await expect(dialog.getByText('Choose another default.')).toBeVisible();
  await checkA11y('Rejected machine assignment');
  await dialog.getByLabel('Use as default').check();
  await dialog.getByRole('button', { name: 'Assign machine' }).click();
  await expect(dialog.getByLabel('Machine', { exact: true })).toBeDisabled();
  await expect(dialog.getByLabel('Use as default')).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Retry assignment' })).toBeVisible();
  await checkA11y('Assignment response was lost');
  await dialog.getByRole('button', { name: 'Retry assignment' }).press('Enter');
  const row = page.getByRole('row').filter({ hasText: code });
  await expect(row).toContainText('Inherited:');
  expect(sent).toEqual([sent[0], sent[1], sent[1]]);
  await expect(add).toBeFocused();
  await page.reload();
  await expect(row).toContainText('Yes');
  await checkA11y('Routing with an assigned machine');
  const other = uniqueCode('SAW');
  await newMachine(page, plant, { code: other, name: 'Saw', group: `Assembly (${group})` });
  await page.goto(href);
  await add.click();
  await dialog.getByLabel('Machine', { exact: true }).selectOption({ label: `${other}, Saw` });
  await expect(dialog.getByRole('option', { name: `${code}, Bench` })).toHaveCount(0);
  await expect(dialog.getByLabel('Use as default')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Assign machine' }).click();
  await expect(dialog.getByRole('button', { name: 'Retry assignment' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(page.getByRole('row').filter({ hasText: other })).toContainText('No');
  await expect(add).toBeFocused();
  await checkA11y('Reconciled assignment after cancellation');
  await page.goto(coreLinks.settings.machines({ plant }).href);
  const bench = page.getByRole('row').filter({ hasText: code });
  await expect(bench).toContainText('1 operation');
  await checkA11y('Machine register with operation counts');
  await bench.getByRole('link', { name: code, exact: true }).press('Enter');
  const routing = page.getByRole('link', { name: /Routing for BR-140, operation 10/ });
  await expect(routing).toHaveAttribute('href', href);
  await checkA11y('Machine with a routing assignment');
  await routing.press('Enter');
  await expect(row).toContainText('Yes');
});
