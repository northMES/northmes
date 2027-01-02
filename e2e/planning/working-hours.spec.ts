// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { newGroup, newMachine, routeOperation } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';

test.use({ plugins: [], actionTimeout: 10000 });

test('maintain shifts and breaks without rewriting a frozen calendar', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(coreLinks.settings.calendars({ plant }).href);
  const hours = await routeOperation(page, 'WorkingHours');
  hours('hold');
  const hoursLink = page.getByRole('link', { name: 'Plant working hours' });
  const target = await hoursLink.boundingBox();
  expect(target?.height ?? 0).toBeGreaterThanOrEqual(24);
  expect(target?.width ?? 0).toBeGreaterThanOrEqual(24);
  await hoursLink.press('Enter');
  try {
    await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
    await checkA11y('Loading working hours', { busy: true });
  } finally {
    hours('pass');
  }
  await expect(page.getByText(/No working hours yet/)).toBeVisible();
  await checkA11y('No working hours yet');
  await page.getByRole('button', { name: 'New calendar' }).press('Enter');
  const zone = page.getByLabel('Time zone', { exact: true });
  const start = page.getByLabel('Production day start');
  await expect(zone).toHaveValue('');
  await expect(page.locator('datalist#plant-zones option[value="Europe/Stockholm"]')).toHaveCount(
    1,
  );
  await expect(start).toHaveValue('');
  await zone.fill('Europe/Unknown');
  await start.fill('05:30');
  const name = uniqueCode('HOURS');
  await page.getByLabel('Calendar name').fill(name);
  const date = page.getByLabel('Effective from');
  await date.fill('2020-01-06');
  const shift = page.getByRole('group', { name: 'Shift 1', exact: true });
  await expect(shift.getByLabel('Start', { exact: true })).toHaveValue('');
  await expect(shift.getByLabel('End', { exact: true })).toHaveValue('');
  await shift.getByLabel('Start', { exact: true }).fill('06:00');
  await shift.getByLabel('End', { exact: true }).fill('14:00');
  await shift.getByRole('button', { name: 'Add break' }).press('Enter');
  await shift.getByLabel('Break 1 start').fill('11:30');
  await shift.getByLabel('Break 1 end').fill('12:00');
  await page.getByRole('button', { name: 'Add shift' }).click();
  const night = page.getByRole('group', { name: 'Shift 2', exact: true });
  await night.getByLabel('Start', { exact: true }).fill('22:00');
  await night.getByLabel('End', { exact: true }).fill('05:00');
  await checkA11y('Two shifts with a lunch break');
  const save = page.getByRole('button', { name: 'Save working hours' });
  await save.click();
  const main = page.getByRole('main');
  await expect(main.getByText(/Check the plant time zone and shift times/)).toBeVisible();
  await checkA11y('Invalid plant time zone');
  await zone.fill('Europe/Stockholm');
  await save.press('Enter');
  const frozen = page.getByRole('region', { name: 'From 2020-01-06' });
  await expect(frozen).toContainText('11:30');
  await expect(frozen).toContainText('22:00');
  await expect(frozen.getByRole('button', { name: 'Edit version' })).toHaveCount(0);
  await checkA11y('Frozen working hours');
  await frozen.getByRole('button', { name: 'New version' }).click();
  await date.fill('2099-01-05');
  await shift.getByLabel('End', { exact: true }).fill('15:00');
  await save.click();
  const future = page.getByRole('region', { name: 'From 2099-01-05' });
  await future.getByRole('button', { name: 'Edit version' }).click();
  await shift.getByLabel('End', { exact: true }).fill('16:00');
  await checkA11y('Editing future shifts');
  await save.click();
  await expect(future).toContainText('16:00');
  await page.reload();
  await expect(frozen).toContainText('14:00');
  await expect(
    page.getByText(/Europe\/Stockholm. The production day starts at 05:30/),
  ).toBeVisible();
  await expect(future).toContainText('16:00');
  await expect(future).toContainText('11:30');
  await checkA11y('Future working hours after reload');
  const url = page.url();
  const group = uniqueCode('GROUP');
  const machine = uniqueCode('CNC');
  await newGroup(page, plant, { code: group, name: 'Milling', scope: /^Plant A$/ });
  await newMachine(page, plant, { code: machine, name: 'Mill', group: `Milling (${group})` });
  const machineUrl = page.url();
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  await checkA11y('Machine on the default calendar');
  await page.goto(url);
  await page.getByRole('button', { name: 'New calendar' }).click();
  await page.getByLabel('Calendar name').fill('Nights');
  await date.fill('2020-01-07');
  await shift.getByLabel('Start', { exact: true }).fill('22:00');
  await shift.getByLabel('End', { exact: true }).fill('06:00');
  await page.getByLabel('Rotation').selectOption('isoParity');
  await page.getByRole('button', { name: 'Add week' }).click();
  const even = page.getByRole('group', { name: 'Even weeks', exact: true });
  await even.getByRole('button', { name: 'Add shift' }).click();
  await even.getByLabel('Start', { exact: true }).fill('21:00');
  await even.getByLabel('End', { exact: true }).fill('05:00');
  await checkA11y('Alternating night shifts');
  await save.click();
  const confirm = page.getByRole('button', { name: 'Confirm start date and save' });
  await expect(confirm).toBeVisible();
  await checkA11y('Midweek calendar confirmation');
  await confirm.press('Enter');
  await expect(page.getByRole('heading', { name: 'Nights' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'From 2020-01-07' })).toContainText(
    '21:00 to 05:00',
  );
  const choose = page.getByLabel('Machine', { exact: true });
  const calendar = page.getByLabel('Assigned calendar', { exact: true });
  const assign = page.getByRole('button', { name: 'Save assignment' });
  await choose.selectOption({ label: `${machine}, Mill` });
  await calendar.selectOption({ label: 'Nights' });
  await assign.press('Enter');
  await expect(main.getByText('Current calendar: Nights')).toBeVisible();
  await page.reload();
  await choose.selectOption({ label: `${machine}, Mill` });
  await expect(main.getByText('Current calendar: Nights')).toBeVisible();
  await checkA11y('Assigned machine calendar');
  await page.goto(machineUrl);
  await page.getByRole('link', { name: 'Milling', exact: true }).press('Enter');
  const nights = page.getByRole('link', { name: 'Nights', exact: true });
  await expect(nights).toBeVisible();
  await checkA11y('Equipment group with a machine calendar');
  await nights.press('Enter');
  await expect(page.getByRole('region', { name: 'From 2020-01-07' })).toContainText(
    '21:00 to 05:00',
  );
  await checkA11y('Calendar from a machine group');
  await page.goto(url);
  await choose.selectOption({ label: `${machine}, Mill` });
  await calendar.selectOption({ value: '' });
  await assign.click();
  await expect(main.getByText(`Current calendar: Plant default (${name})`)).toBeVisible();
  await page.getByRole('button', { name: 'New calendar' }).click();
  await page.getByLabel('Calendar name').fill('Lost response');
  await date.fill('2020-01-06');
  await shift.getByLabel('Start', { exact: true }).fill('09:00');
  await shift.getByLabel('End', { exact: true }).fill('17:00');
  let lose = 'CoreCreateCalendarVersion';
  await page.route('**/graphql', async (route) => {
    if (route.request().postDataJSON().operationName !== lose) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await save.click();
  await expect(main.getByText(/Could not confirm the save/)).toBeVisible();
  await expect(save).toBeDisabled();
  await checkA11y('Unconfirmed calendar write');
  await page.getByRole('button', { name: 'Reload working hours' }).click();
  await expect(page.getByRole('heading', { name: 'Lost response' })).toBeVisible();
  const edit = future.getByRole('button', { name: 'Edit version' });
  await edit.click();
  await shift.getByLabel('End', { exact: true }).fill('16:30');
  lose = 'CoreUpdateCalendarVersion';
  await save.click();
  await expect(main.getByText(/Could not confirm the save/)).toBeVisible();
  await expect(save).toBeDisabled();
  await checkA11y('Unconfirmed calendar update');
  lose = '';
  const reload = page.getByRole('button', { name: 'Reload working hours' });
  await reload.click();
  await expect(future).toContainText('16:30');

  const update = await routeOperation(page, 'CoreUpdateCalendarVersion');
  await edit.click();
  update('forbidden');
  await save.click();
  await expect(main.getByText(/You no longer have permission to save working hours/)).toBeVisible();
  await checkA11y('Calendar management permission revoked');
  update('pass');
  await reload.click();
  await edit.click();
  await shift.getByLabel('End', { exact: true }).fill('17:30');
  hours('fail');
  await save.click();
  await expect(page.getByText(/Working hours saved, but the list could not refresh/)).toBeVisible();
  await checkA11y('Saved calendar could not refresh');
  hours('pass');
  await page.reload();
  await expect(future).toContainText('17:30');
});
