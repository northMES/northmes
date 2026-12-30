// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { coreLinks } from '@northmes/core-contracts';
import { landingPath } from '../apps/web/src/ui/lib/landing-link.ts';
import { expect, test } from './fixtures.ts';

// Both passwords are single-run values. Keep them out of browser traces.
test.use({ firstPlant: true, trace: 'off' });

test('E05-S15 Company admin creates the first plant and returns through Settings', async ({
  page,
  stack,
  checkA11y,
}) => {
  const admin = stack.firstAdmin;
  if (!admin) throw new Error('Expected the new company admin');
  await page.goto(landingPath);
  await expect(page.getByLabel('Email')).toBeVisible();
  await checkA11y('First admin sign in');
  await page.getByLabel('Email').fill(admin.email);
  await page.getByLabel('Password', { exact: true }).fill(admin.temporaryPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  await checkA11y('First admin password change');
  await page.getByLabel('New password', { exact: true }).fill(randomUUID());
  await page.getByRole('button', { name: 'Save and continue' }).click();
  const first = page.getByRole('link', { name: 'Create first plant for First Works' });
  await expect(first).toBeVisible();
  await expect(first).toHaveAttribute('href', `/settings/${admin.companyId}/core/plants`);
  await checkA11y('First plant link');
  const gate = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    if (route.request().postData()?.includes('CorePlantTimeZones')) await gate.promise;
    await route.continue();
  });
  await first.click();
  await expect(page.getByText('Loading plants…')).toBeVisible();
  await checkA11y('Loading plants', { busy: true });
  gate.resolve();
  await expect(page.getByText('No plants yet.')).toBeVisible();
  await expect(page).toHaveTitle('Plants · First Works · NorthMES');
  await checkA11y('First plant form');
  await page.reload();
  await expect(page.getByText('No plants yet.')).toBeVisible();
  await expect(page).toHaveTitle('Plants · First Works · NorthMES');
  await page.getByLabel('Plant name').fill('West Works');
  await page.getByLabel('Slug', { exact: true }).fill('plant-a');
  await page.getByLabel('Time zone', { exact: true }).selectOption('Europe/Stockholm');
  await page.getByLabel('Production day start').fill('06:00');
  await page.getByRole('button', { name: 'Create plant' }).click();
  // Demo Works already uses plant-a. First Works can use it independently.
  const link = page
    .getByRole('listitem')
    .filter({ hasText: '/first-works/plant-a' })
    .getByRole('link', { name: 'West Works', exact: true });
  await expect(link).toHaveAttribute('href', '/first-works/plant-a');
  await checkA11y('Created first plant');
  await page.getByLabel('Plant name').fill('East Works');
  await page.getByLabel('Slug', { exact: true }).fill('plant-a');
  await page.getByLabel('Time zone', { exact: true }).selectOption('Europe/Stockholm');
  await page.getByLabel('Production day start').fill('06:00');
  await page.getByRole('button', { name: 'Create plant' }).click();
  await expect(page.getByLabel('Slug', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await checkA11y('Duplicate slug within First Works');
  await page.reload();
  await link.click();
  const settings = page.getByRole('link', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await checkA11y('First plant dashboard');
  await settings.click();
  const plants = page.getByRole('link', { name: 'Plants', exact: true });
  await expect(plants).toBeVisible();
  await expect(plants).toHaveAttribute(
    'href',
    coreLinks.settings.plants({ plant: 'first-works/plant-a' }).href,
  );
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await checkA11y('First plant settings');
  await plants.click();
  await expect(link).toBeVisible();
  await page.reload();
  await expect(link).toBeVisible();
  await expect(page).toHaveTitle('Plants · West Works · NorthMES');
  await expect(page.getByRole('navigation', { name: 'West Works settings' })).toBeVisible();
  await checkA11y('Plants deep link');
  await page.getByRole('link', { name: 'Calendars', exact: true }).click();
  const hours = page.getByRole('link', { name: 'Plant working hours' });
  await expect(hours).toBeVisible();
  await checkA11y('First plant calendars');
  await hours.click();
  await expect(page.getByText(/production day starts at 06:00 in Europe\/Stockholm/)).toBeVisible();
  await checkA11y('First plant clock before shifts');
  await page.getByRole('button', { name: 'New calendar' }).click();
  await page.getByLabel('Calendar name').fill('West shifts');
  await expect(page.getByLabel('Time zone', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Production day start')).toHaveCount(0);
  await page.getByLabel('Effective from').fill('2020-01-06');
  const shift = page.getByRole('group', { name: 'Shift 1', exact: true });
  await shift.getByLabel('Start', { exact: true }).fill('07:00');
  await shift.getByLabel('End', { exact: true }).fill('15:00');
  await checkA11y('First shift with saved plant clock');
  await page.getByRole('button', { name: 'Save working hours' }).click();
  await expect(page.getByRole('region', { name: 'From 2020-01-06' })).toContainText('07:00');
  await expect(
    page.getByText(/Europe\/Stockholm. The production day starts at 06:00/),
  ).toBeVisible();
  await checkA11y('First calendar with saved plant clock');
});
