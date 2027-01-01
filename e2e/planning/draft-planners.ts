// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import type { BrowserContext, Page } from '@playwright/test';
import { devUsers } from '../../scripts/stack/seed.mjs';
import { expect, plant } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';
import { addPressOperation, assignPress, createPressOrder } from './plant-order.ts';

export async function prepareBoard(page: Page, code: string, orders: string[], machineCount = 1) {
  await addPressOperation(page);
  for (let i = 0; i < machineCount; i++) await assignPress(page, code);
  for (const number of orders) {
    const { row } = await createPressOrder(page, code, number);
    await row.getByRole('button', { name: `Release order ${number}` }).press('Enter');
    await expect(row).toContainText('Released');
  }
  const tuesday = new Date();
  tuesday.setUTCDate(tuesday.getUTCDate() + 9 - tuesday.getUTCDay());
  const from = tuesday.toISOString().slice(0, 10);
  const href = planningLinks.board({ plant }, { source: 'plant', zoom: 'day', from }).href;
  await page.goto(href);
  const calendar = page.getByRole('heading', { name: 'Confirm plant working hours' });
  await expect(calendar.or(page.getByRole('grid', { name: /board/ }))).toBeVisible();
  if (await calendar.isVisible()) {
    await fillFirstCalendar(page);
    await page.getByRole('button', { name: 'Save plant calendar' }).press('Enter');
  }
  return { href, from };
}

export function block(page: Page, order: string) {
  // Overlapping jobs also name each other in their conflict descriptions.
  return page.getByRole('gridcell', { name: new RegExp(`^${order}\\.10 `) });
}

export async function openPlanner(context: BrowserContext, href: string) {
  const planner = await context.newPage();
  await planner.goto(href);
  await planner.getByLabel('Email').fill(devUsers.planner.email);
  await planner.getByLabel('Password', { exact: true }).fill(devUsers.planner.password);
  await planner.getByRole('button', { name: 'Sign in' }).press('Enter');
  return planner;
}

export async function openMove(page: Page, order: string, start: string) {
  const job = block(page, order);
  await job.press('Shift+F10');
  const action = page.getByRole('menuitem', { name: 'Move', exact: true });
  await expect(action).toBeEnabled();
  await action.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Move/ });
  await dialog.getByLabel(/^Start, plant time/).fill(start);
  return dialog;
}

export async function move(
  page: Page,
  order: string,
  start: string,
  beforeSubmit?: () => Promise<void>,
) {
  const dialog = await openMove(page, order, start);
  await beforeSubmit?.();
  const submit = dialog.getByRole('button', { name: 'Move', exact: true });
  await expect(submit).toBeEnabled();
  await submit.press('Enter');
  await expect(block(page, order)).toBeFocused();
}

export async function openDraft(page: Page) {
  await page.getByRole('button', { name: 'My draft, 1 change' }).press('Enter');
  const drawer = page.getByRole('dialog', { name: /My draft/ });
  await expect(drawer).toContainText('Ready to save');
  await expect(drawer.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  return drawer;
}

export async function save(page: Page) {
  const submit = page.getByRole('button', { name: 'Save changes' });
  await submit.focus();
  await expect(submit).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: /My draft/ })).toBeHidden();
  await expect(page.getByText(/Saved times for revision/)).toBeVisible();
}

export async function takeReservation(page: Page, order: string) {
  await page.reload();
  await block(page, order).press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Break soft lock' }).press('Enter');
  const transfer = page.getByRole('dialog', { name: `Break soft lock on ${order}` });
  await transfer.getByLabel('Reason').fill('Shift handover');
  await transfer.getByRole('button', { name: 'Transfer reservation' }).press('Enter');
  await expect(transfer).toBeHidden();
  await expect(block(page, order)).toHaveAccessibleName(/Soft lock: You since/);
}
