// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import type { Page } from '@playwright/test';
import { newGroup, newMachine } from '../equipment.ts';
import { expect, plant, uniqueCode } from '../fixtures.ts';

export async function addPressOperation(page: Page) {
  const panel = page.getByRole('region', { name: 'Routing' });
  await panel.getByRole('button', { name: 'Add operation' }).click();
  const operation = page.getByRole('dialog');
  await operation.getByLabel('Operation name').fill('Press');
  await operation.getByLabel('Cycle time or rate').fill('30');
  await operation.getByRole('button', { name: 'Save operation' }).click();
  await expect(operation).toBeHidden();
  await expect(panel).toContainText('1 operation.');
  await expect(panel.getByRole('button', { name: 'Add operation' })).toBeFocused();
}

export async function createPressOrder(page: Page, code: string, number: string, priority?: number) {
  await page.goto(planningLinks.release({ plant }).href);
  await page.getByRole('button', { name: 'New stock order' }).click();
  await page
    .getByLabel('Article', { exact: true })
    .selectOption({ label: `${code}, Mounting plate` });
  await page.getByLabel('Quantity', { exact: true }).fill('120');
  if (priority !== undefined) await page.getByLabel(/^Priority/).fill(String(priority));
  const deadline = `${new Date().getUTCFullYear() + 1}-04-04`;
  await page.getByLabel('Deadline date', { exact: true }).fill(deadline);
  await page.getByRole('dialog').getByLabel('Order number', { exact: false }).fill(number);
  await page.getByRole('button', { name: 'Create order' }).click();
  await expect(page.getByRole('banner').getByText(`Order ${number} was created.`)).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search by order number' }).fill(number);
  await expect(page.getByText('Rows 1 to 1 of 1')).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: number });
  await expect(row).toContainText('Planned');
  return { row, deadline };
}

export async function assignPress(page: Page, code: string) {
  const group = uniqueCode('GROUP');
  const machine = uniqueCode('PRESS');
  await newGroup(page, plant, { code: group, name: 'Assembly', scope: /^Plant A$/ });
  await newMachine(page, plant, { code: machine, name: 'Bench', group: `Assembly (${group})` });
  const machinePage = page.url();
  await page.goto(coreLinks.routings.routing({ plant, articleNumber: code }).href);
  await page.getByRole('button', { name: 'Assign machine to operation 10' }).click();
  const assignment = page.getByRole('dialog');
  await assignment
    .getByLabel('Machine', { exact: true })
    .selectOption({ label: `${machine}, Bench` });
  await assignment.getByRole('button', { name: 'Assign machine' }).click();
  await expect(page.getByRole('row').filter({ hasText: machine })).toContainText('Inherited:');
  return { machine, machinePage };
}
