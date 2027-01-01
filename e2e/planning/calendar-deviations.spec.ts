// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { devUsers } from '../../scripts/stack/seed.mjs';
import { checkA11y as checkObserver } from '../a11y.ts';
import { newGroup, newMachine, routeOperation } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';

// A separate worker starts with no plant calendar, independent of the other planning specs.
test.use({ plugins: [], actionTimeout: 10000 });

test('#72 keep machine overtime separate from a plant holiday and correct a shared closure', async ({
  page,
  browser,
  baseURL,
  signIn,
  checkA11y,
}, testInfo) => {
  await signIn(planningLinks.board({ plant }, { source: 'plant' }).href);
  await fillFirstCalendar(page);
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm plant working hours' })).toBeHidden();
  const group = uniqueCode('GROUP');
  const machine = uniqueCode('LATHE');
  await newGroup(page, plant, { code: group, name: 'Turning', scope: /^Plant A$/ });
  await newMachine(page, plant, { code: machine, name: 'Lathe', group: `Turning (${group})` });
  await page.goto(coreLinks.settings.calendars({ plant }).href);
  await checkA11y('Calendars with plant exceptions link');
  const pending = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    if (route.request().postDataJSON().operationName === 'CoreCalendarDeviations')
      await pending.promise;
    await route.fallback();
  });
  const exceptions = page.getByRole('link', { name: 'Plant exceptions' });
  await expect(exceptions).toBeVisible();
  const target = await exceptions.boundingBox();
  expect(target?.height).toBeGreaterThanOrEqual(24);
  expect(target?.width).toBeGreaterThanOrEqual(24);
  await exceptions.click();
  try {
    await expect(page.getByRole('heading', { name: 'Plant exceptions' })).toBeVisible();
    await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
    await checkA11y('Plant exceptions loading', { busy: true });
  } finally {
    pending.resolve();
  }
  await expect(page.getByText('No calendar exceptions yet.')).toBeVisible();
  await checkA11y('Plant exceptions before the first holiday');
  await page.getByLabel('Start in plant time').fill('2030-01-08T00:00');
  await page.getByLabel('End in plant time').fill('2030-01-07T00:00');
  await page.getByLabel('Machine', { exact: true }).selectOption({ label: 'Whole plant' });
  await page.getByLabel('Reason').fill('Plant holiday');
  await page.getByRole('button', { name: 'Add exception' }).click();
  await expect(page.getByRole('main').getByText('End must be later than start.')).toBeVisible();
  await checkA11y('Calendar exception with reversed dates');
  const add = async (reason: string, overtime: boolean) => {
    await page.getByLabel('Start in plant time').fill('2030-01-07T00:00');
    await page
      .getByLabel('End in plant time')
      .fill(overtime ? '2030-01-07T06:00' : '2030-01-08T00:00');
    if (!overtime)
      await page.getByLabel('Machine', { exact: true }).selectOption({ label: 'Whole plant' });
    if (overtime) {
      await page.getByLabel('Kind').selectOption({ label: 'Overtime' });
      await page
        .getByLabel('Machine', { exact: true })
        .selectOption({ label: `${machine}, Lathe` });
    }
    await page.getByLabel('Reason').fill(reason);
    await page.getByRole('button', { name: 'Add exception' }).click();
    await expect(page.getByText(reason, { exact: true })).toBeVisible();
  };
  await add('Plant holiday', false);
  await add('Extra turning shift', true);
  await page.reload();
  const holiday = page.getByRole('row').filter({ hasText: 'Plant holiday' });
  const extra = page.getByRole('row').filter({ hasText: 'Extra turning shift' });
  await expect(holiday).toContainText('Whole plant');
  await expect(extra).toContainText(machine);
  await expect(extra).toContainText('2030-01-07 06:00');
  await checkA11y('Machine overtime during a plant holiday');
  const observer = await browser.newContext({
    baseURL,
    extraHTTPHeaders: {
      'x-forwarded-for': `10.202.${testInfo.repeatEachIndex % 256}.${testInfo.retry + 1}`,
    },
  });
  try {
    const other = await observer.newPage();
    await other.goto(
      planningLinks.board({ plant }, { source: 'plant', from: '2030-01-07', zoom: 'week' }).href,
    );
    await other.getByLabel('Email').fill(devUsers.planner.email);
    await other.getByLabel('Password', { exact: true }).fill(devUsers.planner.password);
    await other.getByRole('button', { name: 'Sign in' }).click();
    const closure = other
      .locator(`[data-machine="${machine}"]`)
      .getByRole('button', { name: /Plant holiday/ });
    await expect(closure).toHaveAccessibleName(/Plant holiday, .*06:00 to .*00:00/);
    await checkObserver(other, testInfo, 'Planner sees a holiday shortened by machine overtime');
    await extra.getByRole('button', { name: /Remove/ }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Extra turning shift');
    await expect(dialog).toContainText(`${machine}, Lathe`);
    await expect(dialog).toHaveCSS('opacity', '1');
    await checkA11y('Confirm removal of machine overtime');
    await dialog.getByRole('button', { name: 'Remove exception' }).click();
    await expect(closure).toHaveAccessibleName(/Plant holiday, .*00:00 to .*00:00/, {
      timeout: 5000,
    });
    await checkObserver(other, testInfo, 'Planner sees a full holiday after overtime removal');
  } finally {
    await observer.close();
  }
  await expect(extra).toHaveCount(0);
  await page.reload();
  await expect(holiday).toBeVisible();
  await expect(extra).toHaveCount(0);

  const second = uniqueCode('MILL');
  await newMachine(page, plant, { code: second, name: 'Mill', group: `Turning (${group})` });
  await page.goto(coreLinks.settings.calendars({ plant }, { source: 'plant' }).href);
  await page.getByLabel('Machine', { exact: true }).selectOption({ label: `${machine}, Lathe` });
  await page.getByRole('button', { name: 'Add machine' }).press('Enter');
  const next = page.getByLabel('Machine 2', { exact: true });
  await expect(next).toBeFocused();
  await checkA11y('Choosing another machine');
  await next.selectOption({ label: `${second}, Mill` });
  await page.getByLabel('Start in plant time').fill('2030-01-09T08:00');
  await page.getByLabel('End in plant time').fill('2030-01-09T10:00');
  const reason = 'Repair\nCheck bearings';
  await page.getByLabel('Reason').fill(reason);
  await page.getByRole('button', { name: 'Add exception' }).press('Enter');
  const original = page
    .getByRole('row')
    .filter({ hasText: 'Repair' })
    .filter({ hasText: 'Closure' });
  await expect(original).toContainText(machine);
  await page.reload();
  await expect(original).toContainText(second);
  await expect(original).toContainText(machine);
  await checkA11y('Saved closure on two machines');
  await original.getByRole('button', { name: /Copy/ }).press('Enter');
  await expect(page.getByLabel('Kind')).toBeFocused();
  await expect(page.getByLabel('Reason')).toHaveValue(reason);
  await page.getByLabel('Kind').selectOption({ label: 'Overtime' });
  await checkA11y('Correcting a closure on two machines');
  const create = await routeOperation(page, 'CoreCreateCalendarDeviation');
  create('forbidden');
  await page.getByRole('button', { name: 'Add exception' }).press('Enter');
  await expect(page.getByText(/Could not confirm the exception/)).toBeVisible();
  await expect(original.getByRole('button', { name: /Remove/ })).toBeDisabled();
  await expect(page.getByLabel('Reason')).toHaveValue(reason);
  await checkA11y('Failed correction keeps the draft and the original');
  create('pass');
  const writes: string[] = [];
  page.on('request', (request) => {
    if (!request.url().endsWith('/graphql') || request.method() !== 'POST') return;
    const operation = request.postDataJSON().operationName;
    if (['CoreCreateCalendarDeviation', 'CoreDeleteCalendarDeviation'].includes(operation))
      writes.push(operation);
  });
  const list = await routeOperation(page, 'CoreCalendarDeviations');
  list('fail');
  await page.getByRole('button', { name: 'Add exception' }).press('Enter');
  const retry = page.getByRole('button', { name: 'Retry list refresh' });
  const main = page.getByRole('main');
  const notice = main.getByText(/^(Added|Removed) exception /);
  await expect(retry).toBeVisible();
  await expect(notice).toContainText('Added exception');
  await expect(page.getByRole('button', { name: 'Add exception' })).toHaveCount(0);
  await expect(original).toHaveCount(0);
  await checkA11y('Confirmed addition before list refresh');
  list('hold');
  await retry.press('Enter');
  try {
    await expect(notice).toContainText('Refreshing the list');
    await expect(main.getByRole('status')).toHaveCount(0);
    await checkA11y('Refreshing the confirmed addition');
  } finally {
    list('pass');
  }
  const replacement = page
    .getByRole('row')
    .filter({ hasText: 'Repair' })
    .filter({ hasText: 'Overtime' });
  await expect(replacement).toContainText(machine);
  await expect(replacement).toContainText(second);
  await expect(original).toContainText('Original');
  await expect(replacement.getByRole('button', { name: /Remove Added Overtime/ })).toBeVisible();
  await checkA11y('Closure and overtime before separate removal');
  await original.getByRole('button', { name: /Remove Original Closure/ }).press('Enter');
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(machine);
  await expect(confirm).toContainText(second);
  await expect(confirm).toContainText('Original Closure');
  await expect(confirm).toHaveCSS('opacity', '1');
  await checkA11y('Remove a closure for both machines');
  list('fail');
  await confirm.getByRole('button', { name: 'Remove exception' }).press('Enter');
  await expect(retry).toBeVisible();
  await expect(notice).toContainText('Removed exception');
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Remove/ })).toHaveCount(0);
  await checkA11y('Confirmed removal before list refresh');
  list('pass');
  await retry.press('Enter');
  await expect(replacement).toBeVisible();
  await expect(original).toHaveCount(0);
  expect(writes).toEqual(['CoreCreateCalendarDeviation', 'CoreDeleteCalendarDeviation']);
  await checkA11y('Corrected overtime after removal');
});

test('#72 review all 100 machines and a 500-character reason by keyboard before removal on a small screen', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  const reason = `Repair\n${'X'.repeat(493)}`;
  const id = '019a0000-0000-7000-8000-000000000001';
  const equipmentIds = Array.from(
    { length: 100 },
    (_, i) => `019a0000-0000-7001-8000-${String(i + 1).padStart(12, '0')}`,
  );
  await page.route('**/graphql', async (route) => {
    if (route.request().postDataJSON().operationName !== 'CoreCalendarDeviations')
      return route.fallback();
    await route.fulfill({
      json: {
        data: {
          coreViewer: { plantPermissions: ['core.calendar:manage'] },
          coreCalendars: [{ isDefault: true, timeZone: 'Europe/Stockholm' }],
          coreCalendarDeviations: [
            {
              id,
              kind: 'nonWorking',
              reason,
              equipmentIds,
              startsLocal: '2030-01-09T08:00',
              endsLocal: '2030-01-09T10:00',
            },
          ],
        },
      },
    });
  });
  await signIn(coreLinks.settings.calendars({ plant }, { source: 'plant' }).href);
  const trigger = page.getByRole('button', { name: /Remove Closure: Repair/ });
  await expect(trigger).toBeEnabled();
  await checkA11y('Small screen exception for 100 machines');
  await trigger.press('Enter');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toHaveCSS('opacity', '1');
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const remove = dialog.getByRole('button', { name: 'Remove exception' });
  await expect(cancel).toBeFocused();
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(remove).toBeInViewport({ ratio: 1 });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Shift+Tab');
  const details = dialog.getByRole('region', { name: 'Exception details' });
  await expect(details).toBeFocused();
  await expect(details).toContainText(reason);
  await expect(details.getByRole('listitem')).toHaveCount(100);
  expect(await details.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  const last = details.getByText('019a0000-0000-7001-8000-000000000100');
  await expect(last).not.toBeInViewport();
  await checkA11y('Small screen keyboard review of the full reason');
  // The full-page snapshot resizes the viewport. Check focus and layout after it restores the size.
  await expect(details).toBeFocused();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('End');
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(remove).toBeInViewport({ ratio: 1 });
  await checkA11y('Small screen keyboard review of the last machine');
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await expect(details).toBeFocused();
  await page.keyboard.press('Home');
  await expect(details.getByText(/2030-01-09 08:00/)).toBeInViewport();
  await expect(last).not.toBeInViewport();
  await page.keyboard.press('End');
  await expect(last).toBeInViewport({ ratio: 1 });
  await checkA11y('Landscape keyboard review of the last machine');
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  await expect(remove).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trigger).toBeFocused();
});
