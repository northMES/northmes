// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { expect, plant, test } from './fixtures.ts';

test('#89 company language follows stored article names through the shell', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const general = coreLinks.settings.general({ plant }).href;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let conflict = true;
  await page.route('**/graphql', async (route) => {
    const operation = route.request().postDataJSON()?.operationName;
    if (operation === 'CoreDataLanguageSettings') await held;
    if (operation === 'CoreSaveDataLanguage' && conflict) {
      conflict = false;
      return route.fulfill({
        json: {
          data: null,
          errors: [
            {
              message: 'Settings changed.',
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            },
          ],
        },
      });
    }
    await route.continue();
  });
  await signIn(general);
  await expect(page.getByRole('heading', { name: 'General', level: 1 })).toBeVisible();
  await checkA11y('General loading', { busy: true });
  release();
  const language = page.getByRole('combobox', { name: 'Data language' });
  const reason = page.getByLabel('Reason', { exact: true });
  const save = page.getByRole('button', { name: 'Save company' });
  await expect(language).toHaveValue('');
  await checkA11y('General with no data language');
  await language.selectOption('other');
  await page.getByLabel('Language tag').fill('en_US');
  await save.click();
  await expect(page.getByText('Could not save the data language')).toBeVisible();
  await expect(page.getByLabel('Language tag')).toHaveAttribute('aria-invalid', 'true');
  await checkA11y('General with invalid language and missing reason');
  await language.selectOption('sv');
  await reason.fill('Match article labels');
  await save.click();
  const reload = page.getByRole('button', { name: 'Reload data language' });
  await expect(reload).toBeVisible();
  await checkA11y('General with a conflicting edit');
  await reload.click();
  await expect(language).toHaveValue('');
  await language.selectOption('sv');
  await reason.fill('Match article labels');
  await save.click();
  await expect(page.locator('form').getByText('Data language saved.')).toBeVisible();
  await checkA11y('General with Swedish saved');
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  const nav = page.getByRole('navigation', { name: 'Main' });
  const group = nav.getByRole('button', { name: 'Master data' });
  if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  await nav.getByRole('link', { name: 'Articles', exact: true }).click();
  await page.getByLabel('Search articles').fill('BR-140');
  const row = page.getByRole('row', { name: /Wall bracket.*BR-140/ });
  await expect(row.getByText('Wall bracket', { exact: true })).toHaveAttribute('lang', 'sv');
  await checkA11y('Articles with a data language');
  await row.getByRole('link', { name: 'BR-140' }).click();
  const heading = page.getByRole('heading', {
    level: 1,
    name: 'Wall bracket Article BR-140',
    exact: true,
  });
  await expect(heading).toBeFocused();
  await expect(heading.getByText('Wall bracket', { exact: true })).toHaveAttribute('lang', 'sv');
  await checkA11y('Article with a data language');
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  const name = page.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('Wall bracket');
  await expect(name).toHaveAttribute('lang', 'sv');
  await checkA11y('Edit article with a data language');
  await page.goto(general);
  await expect(language).toHaveValue('sv');
  await language.selectOption('');
  await reason.fill('Mixed languages');
  await save.click();
  await expect(page.locator('form').getByText('Data language cleared.')).toBeVisible();
  await checkA11y('General after clearing the data language');
});
