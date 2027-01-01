// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { expect, plant, test, uniqueCode } from './fixtures.ts';

test('E05-S15 a renamed plant keeps its address and clock after reload', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(coreLinks.settings.plants({ plant }).href);
  const name = uniqueCode('West');
  await page.getByLabel('Plant name').fill(name);
  await page.getByLabel('Slug', { exact: true }).fill(name.toLowerCase());
  await page.getByLabel('Time zone', { exact: true }).selectOption('Europe/Stockholm');
  await page.getByLabel('Production day start').fill('05:30');
  await checkA11y('New plant for rename');
  await page.getByRole('button', { name: 'Create plant' }).click();
  const link = page.getByRole('main').getByRole('link', { name, exact: true });
  await expect(link).toBeVisible();
  await checkA11y('Plant directory before rename');
  const address = (await link.getAttribute('href'))?.slice(1);
  if (!address) throw new Error('Missing plant address');
  await page.goto(coreLinks.settings.plant({ plant: address }).href);
  const url = page.url();
  const field = page.getByLabel('Plant name');
  await expect(field).toHaveValue(name);
  await checkA11y('Plant before rename');
  const next = `New ${name}`;
  await field.fill(next);
  await checkA11y('Edited plant name');
  await page.getByRole('button', { name: 'Save plant name' }).click();
  await expect(page).toHaveTitle(`Plant · ${next} · NorthMES`);
  await page.reload();
  await expect(field).toHaveValue(next);
  await expect(page).toHaveURL(url);
  await expect(page.getByText('Europe/Stockholm', { exact: true })).toBeVisible();
  await expect(page.getByText('05:30', { exact: true })).toBeVisible();
  await checkA11y('Renamed plant');
});
