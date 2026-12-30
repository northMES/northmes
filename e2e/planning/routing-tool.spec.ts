// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';

test('E06-S06 keeps the routing visible while permissions load and retries a failed lookup', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const routing = coreLinks.routings.routing({ plant, articleNumber: 'BR-140' }).href;
  await signIn(routing);
  const main = page.getByRole('main');
  const add = main.getByRole('button', { name: 'Add tool to operation 10' });
  await expect(add).toBeVisible();
  const viewer = Promise.withResolvers<void>();
  let fail = true;
  await page.route('**/graphql', async (route) => {
    if (fail && route.request().postDataJSON().operationName === 'CoreViewer') {
      await viewer.promise;
      return route.fulfill({ json: { errors: [{ message: 'Unavailable' }] } });
    }
    return route.fallback();
  });
  await page.reload();
  try {
    await expect(main.getByText('Loading permissions…')).toBeVisible();
    await expect(add).toHaveCount(0);
    await checkA11y('Routing permissions loading');
  } finally {
    viewer.resolve();
  }
  await expect(main.getByText('Could not load permissions.')).toBeVisible();
  await expect(main.getByText(/You need permission to read tools/)).toHaveCount(0);
  await checkA11y('Routing permissions failed');
  fail = false;
  await main.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(add).toBeVisible();
  await expect(main.getByRole('heading', { name: /^Operation 10 / })).toBeFocused();
  await checkA11y('Routing permissions restored');
});

test('E06-S06 manage a tool on a live operation and follow its usage', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const code = uniqueCode('DIE');
  await signIn(coreLinks.tools.new({ plant }).href);
  await page.getByLabel('Code').fill(code);
  await page.getByLabel('Name', { exact: true }).fill('Mould');
  const usages = Promise.withResolvers<void>();
  const choices = Promise.withResolvers<void>();
  const live = page.locator('#announcer-polite');
  let failUsage = true;
  let failSave = true;
  await page.route('**/graphql', async (route) => {
    const { operationName } = route.request().postDataJSON();
    if (operationName === 'CoreOperationTools' && failUsage) {
      await usages.promise;
      failUsage = false;
      return route.fulfill({ json: { errors: [{ message: 'Unavailable' }] } });
    }
    if (operationName === 'CoreAddOperationTool' && failSave) {
      failSave = false;
      return route.fulfill({ json: { errors: [{ message: 'Assignment refused.' }] } });
    }
    if (operationName === 'CoreTools') await choices.promise;
    return route.fallback();
  });
  await page.getByRole('button', { name: 'Save tool' }).click();
  try {
    await expect(page.getByRole('main').getByText('Loading operations…')).toBeVisible();
    await expect(live).toHaveText('Loading operations…');
    await checkA11y('Loading tool assignments');
  } finally {
    usages.resolve();
  }
  await expect(live).toHaveText('Could not load operations.');
  await checkA11y('Tool usage lookup failed');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(
    page.getByRole('main').getByText('No operations use this tool at this plant.'),
  ).toBeVisible();
  await expect(live).toHaveText('No operations use this tool at this plant.');
  await checkA11y('Tool without assignments');
  const routing = coreLinks.routings.routing({ plant, articleNumber: 'BR-140' }).href;
  await page.goto(routing);
  const add = page.getByRole('button', { name: 'Add tool to operation 10' });
  await expect(add).toBeVisible();
  await checkA11y('Routing before tool assignment');
  await add.press('Enter');
  const dialog = page.getByRole('dialog');
  try {
    await expect(dialog.getByText('Loading tools…')).toBeVisible();
    await expect(live).toHaveText('Loading tools…');
    await expect(dialog).toHaveCSS('opacity', '1');
    await checkA11y('Loading tools for an operation');
  } finally {
    choices.resolve();
  }
  await dialog.getByLabel('Tool', { exact: true }).selectOption({ label: `${code}, Mould` });
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Add tool to operation');
  const count = dialog.getByLabel('Pieces per cycle', { exact: true });
  await count.fill('0');
  const save = dialog.getByRole('button', { name: 'Save assignment' });
  await save.click();
  await expect(dialog.getByText(/Enter a positive count/)).toBeVisible();
  await expect(live).toContainText('Enter a positive count');
  await checkA11y('Invalid tool override');
  await count.fill('7,25');
  await save.click();
  await expect(dialog.getByText(/Assignment refused/)).toBeVisible();
  await expect(live).toContainText('Assignment refused');
  await checkA11y('Refused tool assignment');
  await save.click();
  const tool = page.getByRole('link', { name: `${code} Mould` });
  await expect(tool).toBeVisible();
  await expect(live).toHaveText('Tool assignment saved.');
  await page.reload();
  await expect(page.getByText('7,25 pieces per cycle')).toBeVisible();
  await checkA11y('Operation with a tool override');
  await tool.click();
  const usage = page.getByRole('link', { name: 'BR-140, operation 10' });
  await expect(usage).toBeVisible();
  await expect(live).toHaveText('1 operation uses this tool at this plant.');
  expect((await usage.boundingBox())?.height).toBeGreaterThanOrEqual(24);
  await checkA11y('Tool with a routing assignment');
  const renamed = uniqueCode('MOULD');
  const detail = page.url();
  await page.getByRole('link', { name: 'Edit tool' }).click();
  await page.getByLabel('Code', { exact: true }).fill(renamed);
  await checkA11y('Change the code of an assigned tool');
  await page.getByRole('button', { name: 'Save tool' }).click();
  await expect(page).toHaveURL(detail);
  await expect(page.getByRole('heading', { name: `Tool ${renamed}` })).toBeVisible();
  await expect(usage).toBeVisible();
  await checkA11y('Tool usage after a code change');
  await usage.click();
  const renamedTool = page.getByRole('link', { name: `${renamed} Mould` });
  await expect(renamedTool).toBeVisible();
  const edit = page.getByRole('button', { name: `Edit ${renamed}` });
  await edit.press('Enter');
  await expect(count).toHaveValue('7,25');
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Edit the tool override');
  await count.fill('');
  await save.click();
  await expect(page.getByText('No override', { exact: true })).toBeVisible();
  await expect(edit).toBeFocused();
  await checkA11y('Operation with inherited pieces per cycle');
  const remove = page.getByRole('button', { name: `Remove ${renamed}` });
  await remove.press('Enter');
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('Confirm removal of a tool');
  await dialog.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(remove).toBeFocused();
  await remove.press('Enter');
  await dialog.getByRole('button', { name: 'Remove assignment' }).press('Enter');
  await expect(renamedTool).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(live).toHaveText('Tool assignment removed.');
  await checkA11y('Focus after removing a tool');
  await page.reload();
  await expect(add).toBeVisible();
  await expect(renamedTool).toHaveCount(0);
});
