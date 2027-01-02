// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { routeOperation } from '../equipment.ts';
import { expect, plant, test } from '../fixtures.ts';

test.use({ volumeOrders: 'long-routing' });

test('edit and retire an operation material on the live order', async ({
  page,
  signIn,
  checkA11y,
}) => {
  test.slow();
  await signIn(coreLinks.settings.warehouses({ plant }).href);
  await page.getByRole('button', { name: 'New warehouse' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Code').fill('MAT-A');
  await form.getByLabel('Name', { exact: true }).fill('Materials');
  await form.getByLabel('Plant', { exact: true }).selectOption({ label: 'Plant A' });
  await form.getByRole('button', { name: 'Save warehouse' }).click();
  await expect(page.getByRole('row', { name: /MAT-A.*Materials/ })).toBeVisible();
  await page.goto(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  await form.getByLabel('Article', { exact: true }).selectOption({ label: 'BR-140, Wall bracket' });
  await form.getByLabel('Quantity', { exact: true }).fill('12');
  await form.getByLabel('Deadline date').fill('2029-03-03');
  await form.getByLabel('Order number').fill('MAT-42');
  await form.getByRole('button', { name: 'Create order' }).click();
  const row = page.getByRole('row').filter({ hasText: 'MAT-42' });
  await expect(form).toHaveCount(0);
  await expect(row).toContainText('Planned');
  await checkA11y('Order ready for material setup');
  await row.getByRole('button', { name: 'Release order MAT-42' }).click();
  await expect(row).toContainText('Released');
  const materials = await routeOperation(page, 'OrderMaterials', 'planningOrderMaterials');
  materials('hold');
  await row.getByRole('link', { name: 'MAT-42' }).click();
  const list = page.getByRole('region', { name: 'Materials', exact: true });
  await expect(list).toContainText('Loading materials');
  await checkA11y('Loading materials', { busy: true });
  materials('pass');
  await expect(list).toContainText('No materials.');
  await checkA11y('Empty operation materials');
  const next = list.getByRole('button', { name: 'Next material operations' });
  const previous = list.getByRole('button', { name: 'Previous material operations' });
  const operation = (number: number) =>
    list.getByRole('heading', { name: `Operation MAT-42.${number}`, exact: true });
  await expect(previous).toBeDisabled();
  for (const number of [260, 510, 760, 1010]) {
    await next.press('Enter');
    await expect(operation(number)).toBeFocused();
    await checkA11y(`Material operations starting at ${number}`);
  }
  await expect(next).toBeDisabled();
  await previous.press('Enter');
  await expect(operation(760)).toBeFocused();
  await expect(operation(1000)).toBeVisible();
  await next.press('Enter');
  await expect(operation(1010)).toBeFocused();
  const choices = await routeOperation(page, 'MaterialChoices', 'coreArticles');
  choices('hold');
  await list.getByRole('button', { name: 'Add material to MAT-42.1010' }).click();
  await expect(form).toContainText('Loading articles');
  await expect(form).toHaveCSS('opacity', '1');
  await checkA11y('Loading material choices', { busy: true });
  choices('pass');
  await expect(form.getByLabel('Material article')).toBeEnabled();
  await form
    .getByLabel('Material article')
    .selectOption({ label: 'PN-305, Side panel' }, { timeout: 5000 });
  await form
    .getByLabel('Source warehouse')
    .selectOption({ label: 'MAT-A, Materials' }, { timeout: 5000 });
  await form.getByLabel('Total quantity (pcs)').fill('2,000001');
  const note = 'Keep dry\nStack flat\n'.repeat(49).trim();
  await form.getByLabel('Note').fill(note);
  await checkA11y('Add a material total');
  await form.getByRole('button', { name: 'Save material' }).click();
  await expect(list).toContainText('2,000001 pcs total from MAT-A');
  await expect(operation(1010)).toBeFocused();
  const orderUrl = page.url();
  await page.goto(planningLinks.stock({ plant }).href);
  await page.getByLabel('Warehouse', { exact: true }).selectOption({ label: 'MAT-A, Materials' });
  await page.getByRole('searchbox', { name: 'Search articles' }).fill('PN-305');
  await page.getByRole('link', { name: /PN-305/ }).click();
  const requirements = page.getByRole('table', { name: 'Material requirements' });
  await expect(requirements.getByRole('row', { name: /MAT-42\.1010/ })).toContainText('2,000001');
  await expect(requirements).toContainText('Time unconfirmed');
  await checkA11y('Unplaced operation stock requirement');
  while (page.url() !== orderUrl) {
    const current = page.url();
    await page.goBack();
    await expect(page).not.toHaveURL(current);
  }
  await expect(operation(1010)).toBeVisible();
  const lines = await routeOperation(page, 'OrderMaterialLines', 'planningOrderMaterialLines');
  // Simulate an oversized preview. Read the actual saved line through the paged query.
  let overflow = true;
  await page.route('**/graphql', async (route) => {
    if (!overflow || route.request().postDataJSON().operationName !== 'OrderMaterials')
      return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    for (const { node } of json.data.planningOrderMaterials.edges) {
      if (node.hasMaterials) node.lines = null;
    }
    await route.fulfill({ response, json });
  });
  lines('hold');
  await page.reload();
  await expect(list).toContainText('Material operations, page 5');
  const show = list.getByRole('button', { name: /Show materials for/ });
  await expect(show).toBeVisible();
  await checkA11y('Large operation material list');
  await show.click();
  await expect(list).toContainText('Loading materials for');
  await checkA11y('Loading material lines', { busy: true });
  lines('fail');
  await page.reload();
  await show.click();
  overflow = false;
  await expect(list).toContainText('Could not load materials for');
  await checkA11y('Unavailable material lines');
  lines('pass');
  await list.getByRole('button', { name: 'Retry' }).click();
  await expect(list).toContainText('Keep dry');
  await checkA11y('Saved material');
  await list.getByRole('button', { name: /Edit PN-305/ }).click();
  await expect(form.getByLabel('Total quantity')).toHaveValue('2,000001');
  await expect(form.getByLabel('Source warehouse')).toHaveValue(/.+/);
  await expect(form.getByLabel('Note')).toHaveValue(note);
  await expect(form).toHaveCSS('opacity', '1');
  await expect(form).toBeInViewport({ ratio: 1 });
  const save = form.getByRole('button', { name: 'Save material' });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  await checkA11y('Edit a long material note');
  await form.getByLabel(/Find a warehouse/).fill('missing');
  await expect(form).toContainText('No matching warehouses.');
  await expect(form.getByLabel('Source warehouse')).toHaveValue(/.+/);
  await expect(form).toHaveCSS('opacity', '1');
  await form.getByLabel('Total quantity').fill('3,000000');
  await checkA11y('Edit material');
  materials('fail');
  await form.getByRole('button', { name: 'Save material' }).click();
  await expect(list).toContainText(/Material saved.*could not refresh/i);
  await expect(list.getByRole('button', { name: 'Retry' })).toBeFocused();
  await expect(form).toHaveCount(0);
  await checkA11y('Saved material with unavailable refresh');
  materials('pass');
  await list.getByRole('button', { name: 'Retry' }).click();
  await expect(list).toContainText('PN-305, 3 pcs total from MAT-A');
  await expect(operation(1010)).toBeFocused();
  await list.getByRole('button', { name: /Retire PN-305/ }).click();
  await expect(form).toHaveCSS('opacity', '1');
  await checkA11y('Confirm material retirement');
  materials('fail');
  await form.getByRole('button', { name: 'Retire material' }).click();
  await expect(list).toContainText(/Material saved.*could not refresh/i);
  materials('pass');
  await page.goBack();
  await expect(operation(760)).toBeFocused();
  materials('fail');
  await page.goForward();
  await expect(list).toContainText('Could not load materials.');
  await checkA11y('Unavailable material page');
  materials('pass');
  await list.getByRole('button', { name: 'Retry' }).click();
  await expect(list).not.toContainText('Keep dry');
  await expect(form).toHaveCount(0);
  await expect(list).toContainText('No materials.');
  await expect(operation(1010)).toBeFocused();
  await checkA11y('Retired material');
});
