// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, plantB, test } from '../fixtures.ts';

// A separate worker database keeps the company-wide format change out of other specs.
test.use({ plugins: [], locale: 'en-US', timezoneId: 'America/New_York' });

test('ADR 0024 replaces an incomplete Temporal before the shell loads', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'Temporal', {
      configurable: true,
      value: { ZonedDateTime: class {} },
    });
  });
  await signIn(`${coreLinks.settings.plant({ plant }).href}?preview=noCalendar`);
  await expect(page.getByRole('heading', { level: 1, name: 'Plant' })).toBeVisible();
  expect(
    await page.evaluate(
      () => typeof globalThis.Temporal.ZonedDateTime.prototype.getTimeZoneTransition,
    ),
  ).toBe('function');
  // The day-start validator imports Temporal directly and checks Stockholm's DST transitions.
  const start = page.getByRole('textbox', { name: 'Production day start' });
  await start.fill('02:30');
  await start.blur();
  await expect(start).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText(/Choose a time outside the hour the clocks change/)).toBeVisible();
  await checkA11y('Plant clock validation with a partial native Temporal implementation');
});

test('E06-S13 live order deadlines follow the company and plant across a same-document switch', async ({
  page,
  signIn,
  checkA11y,
}) => {
  // Exercise the supported browser floor before any application code loads (ADR 0024).
  await page.addInitScript(() => {
    Reflect.deleteProperty(globalThis, 'Temporal');
  });
  const save = async (choice: string) => {
    await page.getByRole('combobox', { name: 'Date format' }).selectOption(choice);
    await page.getByRole('textbox', { name: 'Reason' }).fill('Match the shift sheet');
    await page.getByRole('button', { name: 'Save formats' }).click();
    await expect(page.locator('form').getByText('Formats saved.', { exact: true })).toBeVisible();
  };
  await signIn(coreLinks.settings.companyFormats({ plant }).href);
  await page.getByRole('combobox', { name: 'Clock' }).selectOption('h12');
  await page.getByRole('combobox', { name: 'Number format' }).selectOption('pointComma');
  await save('dmyDot');
  await checkA11y('Company date and clock saved');
  await page.goto(coreLinks.settings.plantFormats({ plant: plantB }).href);
  await expect(page.getByRole('combobox', { name: 'Date format' })).toContainText(
    'Use company value: 25.10.2026',
  );
  await save('iso');
  await checkA11y('Plant B overrides only the date format');

  await page.goto(planningLinks.orders({ plant }).href);
  const listStart = await page.evaluate(() => performance.timeOrigin);
  const order = page
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: '1001', exact: true }) });
  await expect(order).toContainText(/06\.11\.2026 3:00 pm (CET|GMT\+1)/);
  await expect(order).toContainText(/05\.11\.2026 10:45 am (CET|GMT\+1)/);
  await expect(page.getByText(/Example import:/)).toContainText(/6:40 am (CET|GMT\+1)/);
  await checkA11y('Plant A production order dates');
  await page.getByRole('button', { name: /Plant A, switch plant/ }).click();
  await page.getByRole('menuitem', { name: 'Plant B' }).click();
  await expect(order).toContainText('2026-11-05 10:45 am');
  // G1 overrides the deadline rule at Plant A only. Plant B defaults to midnight.
  await expect(order).toContainText('2026-11-06 12:00 am');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(listStart);
  await checkA11y('Plant B production order dates');

  const deadline = async (slug: string, number: string, expected: string) => {
    await page.goto(planningLinks.release({ plant: slug }).href);
    await page.getByRole('button', { name: `Edit deadline for order ${number}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('2:05 pm or 14:05')).toBeVisible();
    await dialog.getByLabel('Deadline date').fill(slug === plant ? '25.10.2026' : '2026-10-25');
    await dialog.getByLabel('Deadline time').fill('2:05 pm');
    await expect(dialog).toHaveCSS('opacity', '1');
    await checkA11y(`Local deadline editor at ${slug}`);
    await dialog.getByRole('button', { name: 'Save deadline' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: number })).toContainText(expected);
    await checkA11y(`Saved order deadline at ${slug}`);
  };
  await deadline(plantB, 'DEV-1003', '2026-10-25 2:05 pm');
  await deadline(plant, 'DEV-1001', '25.10.2026 2:05 pm');
  const documentStart = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole('button', { name: /Plant A, switch plant/ }).click();
  await page.getByRole('menuitem', { name: 'Plant B' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'DEV-1003' })).toContainText(
    '2026-10-25 2:05 pm',
  );
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  await checkA11y('Plant B deadline after switching from Plant A');

  // Change the override without reloading the shell, then reconnect on the list.
  await page.evaluate(
    (path) => {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    coreLinks.settings.plantFormats({ plant: plantB }).href,
  );
  await save('dmySlash');
  await page.goBack();
  const row = page.getByRole('row').filter({ hasText: 'DEV-1003' });
  await expect(row.getByRole('cell', { name: /^1\.200\b/ })).toBeVisible();
  await expect(row).toContainText('2026-10-25 2:05 pm');
  await row.getByRole('button', { name: /Edit deadline/ }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Deadline date').fill('2026-10-26');
  await expect(editor).toHaveCSS('opacity', '1');
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect(page.locator('table').getByText('25/10/2026 2:05 pm')).toBeVisible();
  await expect(
    page.locator('section[aria-label="Selected order"]').getByText('25/10/2026 2:05 pm'),
  ).toBeVisible();
  await expect(editor.getByLabel('Deadline date')).toHaveValue('2026-10-26');
  await expect(editor.getByText('YYYY-MM-DD')).toBeVisible();
  await checkA11y('Deadline draft retains its original format after reconnect');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).toHaveCount(0);
  await expect(row).toContainText('25/10/2026 2:05 pm');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  // The sidebar expands from the settings rail when returning to the list.
  await expect(page.locator('#sidebar-group-planning')).toHaveCSS('opacity', '1');
  await checkA11y('Current plant deadline after reconnect');
  await page.getByRole('button', { name: /Plant B, switch plant/ }).click();
  await page.getByRole('menuitem', { name: 'Plant A' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'DEV-1001' })).toContainText(
    '25.10.2026 2:05 pm',
  );
  await page.getByRole('button', { name: /Plant A, switch plant/ }).click();
  await page.getByRole('menuitem', { name: 'Plant B' }).click();
  await expect(row).toContainText('25/10/2026 2:05 pm');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  await checkA11y('Revisited Plant B with its current date format');
});
