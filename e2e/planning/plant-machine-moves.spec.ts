// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import type { Locator, Page } from '@playwright/test';
import { newGroup, newMachine } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { includeFirstCalendarChange } from './calendar-frame.ts';

// Keep the confirmed plant calendar in a separate worker from the first-calendar specs.
test.use({ plugins: [], actionTimeout: 10000 });

async function save(page: Page) {
  await expect(page.locator('main').getByText('Saving draft…', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
  const submit = page.getByRole('button', { name: 'Save changes' });
  await expect(submit).toBeEnabled();
  for (
    let step = 0;
    step < 15 && !(await submit.evaluate((button) => button === document.activeElement));
    step++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  // A board refresh can disable Save while we tab through the drawer.
  await submit.and(page.locator(':focus[aria-disabled="false"]')).press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText(/Saved times for revision/)).toBeVisible();
}

async function placeJob(page: Page, code: string, firstCalendarPublished: () => Promise<boolean>) {
  const order = uniqueCode('MOVE');
  const job = `${order}.10`;
  const routing = page.getByRole('region', { name: 'Routing' });
  await routing.getByRole('button', { name: 'Add operation' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Operation name').fill('Turn');
  await dialog.getByLabel('Cycle time or rate').fill('60');
  await dialog.getByRole('button', { name: 'Save operation' }).click();
  await expect(routing).toContainText('1 operation.');

  const group = uniqueCode('SHOP');
  await newGroup(page, plant, { code: group, name: 'Shop', scope: /^Plant A$/ });
  const first = uniqueCode('A');
  const mill = uniqueCode('B');
  const second = uniqueCode('C');
  const allowed = [
    [first, 'Lathe 1'],
    [second, 'Lathe 2'],
  ] as const;
  for (const [machine, name] of [...allowed, [mill, 'Mill'] as const]) {
    await newMachine(page, plant, { code: machine, name, group: `Shop (${group})` });
  }
  await page.goto(coreLinks.routings.routing({ plant, articleNumber: code }).href);
  for (const [machine, name] of allowed) {
    await page.getByRole('button', { name: 'Assign machine to operation 10' }).click();
    await dialog
      .getByLabel('Machine', { exact: true })
      .selectOption({ label: `${machine}, ${name}` });
    await dialog.getByRole('button', { name: 'Assign machine' }).click();
    await expect(page.getByRole('row').filter({ hasText: machine })).toContainText('Inherited:');
  }

  await page.goto(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  await dialog
    .getByLabel('Article', { exact: true })
    .selectOption({ label: `${code}, Mounting plate` });
  await dialog.getByLabel('Quantity', { exact: true }).fill('240');
  await dialog.getByLabel('Deadline date').fill(`${new Date().getUTCFullYear() + 1}-04-04`);
  await dialog.getByLabel('Order number').fill(order);
  await dialog.getByRole('button', { name: 'Create order' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: order });
  await row.getByRole('button', { name: `Release order ${order}` }).click();
  await expect(row).toContainText('Released');
  // Next Tuesday gives both moves a full shift regardless of the day the suite runs.
  const tuesday = new Date();
  tuesday.setUTCDate(tuesday.getUTCDate() + 9 - tuesday.getUTCDay());
  const from = tuesday.toISOString().slice(0, 10);
  await page.goto(planningLinks.board({ plant }, { source: 'plant', zoom: 'day', from }).href);
  const calendar = page.getByRole('heading', { name: 'Confirm plant working hours' });
  await expect(calendar.or(page.getByRole('grid', { name: /board/ }))).toBeVisible();
  if (await calendar.isVisible()) {
    await page.getByLabel('Time zone', { exact: true }).fill('Europe/Stockholm');
    await includeFirstCalendarChange(page, firstCalendarPublished);
    await page.getByRole('button', { name: 'Save plant calendar' }).click();
  }
  const block = page.locator(`[data-job-order="${job}"]`);
  await expect(block).toBeVisible();
  await block.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Move' }).click();
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await dialog.getByRole('radio', { name: /Lathe 1/ }).click();
  await dialog.getByLabel(/^Start, plant time/).fill(`${from} 08:00`);
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  const machine = (id: string) => page.locator(`[data-machine="${id}"]`);
  const source = machine(first).locator(block);
  await expect(source).toBeFocused();
  await save(page);
  await page.reload();
  await expectMoveReady(page, source, from);
  return {
    from,
    job,
    source,
    rejected: machine(mill),
    target: machine(second),
    moved: machine(second).locator(block),
  };
}

async function expectMoveReady(
  page: Page,
  source: Locator,
  from: string,
  machine = 'Lathe 1',
  start = '08:00',
  end = '12:00',
) {
  await expect(source).toHaveAccessibleName(
    new RegExp(`${machine}, ${from} ${start}( CES?T)? to ${from} ${end}`),
  );
  // The saved placement can arrive before the private draft enables move input.
  await source.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Move', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(source).toBeFocused();
}

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Expected a visible board target');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('#90 a refused drop leaves the saved job on Lathe 1 and a valid drop saves it on Lathe 2', async ({
  page,
  stack,
  newArticle,
  checkA11y,
}) => {
  test.slow();
  const { from, job, source, rejected, target, moved } = await placeJob(
    page,
    (await newArticle()).code,
    stack.firstCalendarPublished,
  );
  const drag = async () => {
    await source.hover();
    const { x, y } = await center(source);
    await page.mouse.down();
    await page.mouse.move(x + 5, y);
    await page.mouse.move(x, (await center(target)).y, { steps: 6 });
    await expect(target.locator('[data-move-preview]')).toBeVisible();
    return x;
  };
  const x = await drag();
  await page.mouse.move(x, (await center(rejected)).y);
  await expect(rejected.getByRole('rowheader')).toHaveAccessibleName('Mill, not allowed for Turn');
  await expect(rejected.locator('[data-not-allowed-hatch]')).toBeVisible();
  await expect(source).toHaveCSS('cursor', 'not-allowed');
  await expect(target.locator('[data-move-preview]')).toBeVisible();
  await checkA11y('Dragging over a machine outside the routing');
  // The screenshot can move the pointer. Release directly over the mill.
  await page.mouse.move(x, (await center(rejected)).y);
  await expect(source).toHaveCSS('cursor', 'not-allowed');
  await page.mouse.up();
  await expect(page.locator('#announcer-polite')).toHaveText(
    `Cannot move ${job}: not allowed on Mill. This operation runs on Lathe 1 and Lathe 2.`,
  );
  await expect(rejected.getByRole('rowheader')).toHaveAccessibleName('Mill');
  await checkA11y('Refused plant drop');
  const board = page.url();
  await page.getByRole('link', { name: 'Plant job orders' }).click();
  const saved = page.getByRole('row').filter({ hasText: job });
  await expect(saved).toContainText('Lathe 1');
  await expect(saved).not.toContainText(/Mine|Another planner|My draft/);
  await checkA11y('No reservation after a refused plant drop');
  await page.goto(board);
  await expectMoveReady(page, source, from);
  await expect(page.getByRole('button', { name: /My draft, / })).toHaveCount(0);
  await drag();
  await page.mouse.up();
  await expect(moved).toBeFocused();
  await expect(moved).toHaveAttribute('data-states', /draft/);
  await moved.hover();
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await checkA11y('Allowed plant drop in my draft');
  await save(page);
  await page.reload();
  await expectMoveReady(page, moved, from, 'Lathe 2');
  await expect(page.getByRole('button', { name: /My draft, / })).toHaveCount(0);
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await checkA11y('Saved plant drop after reload');
});

test('#91 keyboard Move skips the mill, cancels and then saves the new machine and time', async ({
  page,
  stack,
  newArticle,
  checkA11y,
}) => {
  test.slow();
  const { from, job, source, rejected, target, moved } = await placeJob(
    page,
    (await newArticle()).code,
    stack.firstCalendarPublished,
  );
  const spoken = page.locator('#announcer-polite');
  expect((await center(rejected)).y).toBeGreaterThan((await center(source)).y);
  expect((await center(rejected)).y).toBeLessThan((await center(target)).y);
  await source.press('m');
  await expect(rejected.getByRole('rowheader')).toHaveAccessibleName('Mill, not allowed for Turn');
  await page.keyboard.press('ArrowDown');
  const preview = target.locator('[data-move-preview]');
  await expect(preview).toBeVisible();
  await expect(source).toBeFocused();
  await checkA11y('Keyboard preview on the next allowed lathe');
  await page.keyboard.press('Escape');
  await expect(spoken).toHaveText('Move cancelled.');
  await expect(source).toBeFocused();
  await expect(rejected.getByRole('rowheader')).toHaveAccessibleName('Mill');
  await expect(page.getByRole('button', { name: /My draft, / })).toHaveCount(0);
  await checkA11y('Cancelled keyboard move');

  await page.keyboard.press('m');
  await page.keyboard.press('ArrowDown');
  await expect(preview).toBeVisible();
  await page.keyboard.press('ArrowRight');
  const zone = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Stockholm',
    timeZoneName: 'short',
  })
    .formatToParts(new Date(`${from}T10:00:00Z`))
    .find((part) => part.type === 'timeZoneName')?.value;
  expect(zone).toMatch(/^CES?T$/);
  const span = `${from} 09:00 ${zone} to ${from} 13:00 ${zone}`;
  const step = `Lathe 2, ${span}. Not saved.`;
  await expect(target.locator('[data-drag-tooltip]')).toHaveText(span);
  await expect(spoken).toHaveText(step);
  await page.keyboard.press('Enter');
  await expect(spoken).toHaveText(`${job} moved to ${step}`);
  await expect(moved).toBeFocused();
  await expect(moved).toHaveAttribute('data-states', /draft/);
  await checkA11y('Keyboard move on the plant board');
  await page.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await page.reload();
  await expect(moved).toHaveAttribute('data-states', /draft/);
  await checkA11y('Restored keyboard move');
  await save(page);
  await page.reload();
  await expectMoveReady(page, moved, from, 'Lathe 2', '09:00', '13:00');
  await expect(page.getByRole('button', { name: /My draft, / })).toHaveCount(0);
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await checkA11y('Committed keyboard move');
});
