// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { expect, plant, test } from '../fixtures.ts';

test('E06-S13 a plant inherits the company date, overrides it and clears the override', async ({
  page,
  signIn,
  checkA11y,
}) => {
  const dates = page.getByRole('combobox', { name: 'Date format' });
  const save = page.getByRole('button', { name: 'Save formats' });
  const confirmation = page.locator('form').getByText('Formats saved.', { exact: true });
  async function setDate(value: string, state: string) {
    await dates.selectOption(value);
    await page.getByRole('textbox', { name: 'Reason' }).fill('Match work instructions');
    await save.click();
    await expect(confirmation).toBeVisible();
    await checkA11y(state);
  }
  await signIn(coreLinks.settings.companyFormats({ plant }).href);
  await expect(dates).toHaveValue('');
  await checkA11y('Company formats');
  await dates.selectOption('dmyDot');
  await save.click();
  await expect(page.getByRole('group', { name: 'Formats not saved' })).toBeFocused();
  await checkA11y('Company formats missing reason');
  const pending = Promise.withResolvers<void>();
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await page.route('**/graphql', async (route) => {
    if (route.request().postDataJSON().operationName === 'CoreSavePresentationSettings') {
      await pending.promise;
    }
    return route.continue();
  });
  await page.getByRole('textbox', { name: 'Reason' }).fill('Match work instructions');
  await expect(cancel).toBeEnabled();
  await save.click();
  try {
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await expect(cancel).toBeDisabled();
    await checkA11y('Company formats saving', { busy: true });
  } finally {
    pending.resolve();
  }
  await expect(confirmation).toBeVisible();
  await expect(page.locator('#announcer-polite')).toHaveText('Formats saved.');
  await expect(cancel).toBeEnabled();
  await checkA11y('Company date saved');
  await page.getByRole('link', { name: 'Plant formats', exact: true }).click();
  await expect(dates).toHaveAccessibleDescription(/Source: company/);
  await expect(dates.locator('option:checked')).toHaveAccessibleName(
    'Use company value: 25.10.2026, day first with dots',
  );
  await checkA11y('Plant formats inherited');
  await setDate('iso', 'Plant date override');
  await page.reload();
  await expect(dates).toHaveValue('iso');
  await checkA11y('Plant formats reloaded');
  await setDate('', 'Plant date cleared');
  await expect(dates).toHaveAccessibleDescription(/Source: company/);
  await page.getByRole('link', { name: 'Company formats', exact: true }).click();
  await expect(dates).toHaveValue('dmyDot');
  await setDate('', 'Company date cleared');
});

test('E06-S13 a forbidden reload after a conflict ends editing and offers Settings', async ({
  page,
  signIn,
  checkA11y,
}) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let revoked = false;
  await page.route('**/graphql', async (route) => {
    const operation = route.request().postDataJSON().operationName;
    if (operation === 'CoreSavePresentationSettings') {
      revoked = true;
      return route.fulfill({
        json: {
          errors: [
            {
              message: 'Conflict',
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            },
          ],
        },
      });
    }
    if (operation === 'CorePresentationSettings') {
      if (revoked)
        return route.fulfill({
          json: {
            errors: [
              {
                message: 'Forbidden',
                extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' },
              },
            ],
          },
        });
      await gate;
    }
    return route.continue();
  });
  await signIn(coreLinks.settings.plantFormats({ plant }).href);
  await expect(page.getByRole('heading', { name: 'Plant formats', level: 1 })).toBeVisible();
  await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
  await checkA11y('Plant formats loading', { busy: true });
  release();
  await page.getByRole('combobox', { name: 'Clock' }).selectOption('h12');
  await page.getByRole('textbox', { name: 'Reason' }).fill('Match work instructions');
  await checkA11y('Plant formats edited');
  await page.getByRole('button', { name: 'Save formats' }).click();
  await expect(page.getByRole('group', { name: /changed while you edited/ })).toBeFocused();
  await checkA11y('Plant formats conflict');
  await page.getByRole('button', { name: 'Reload format set' }).click();
  await expect(page.getByRole('group', { name: 'Access to formats changed' })).toBeFocused();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  const settings = page.getByRole('link', { name: 'Go to Settings' });
  await expect(settings).toBeVisible();
  await expect(settings).toHaveAttribute('href', `/${plant}/settings`);
  await checkA11y('Plant formats permission revoked');
});
