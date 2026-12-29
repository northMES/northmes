// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import type { Page } from '@playwright/test';
import { expect, plant } from '../fixtures.ts';

/** Enter a released order, then navigate in the same tab to keep the in-memory order. */
export async function openUnplacedOrder(page: Page, signIn: (href: string) => Promise<void>) {
  await signIn(`${planningLinks.orders.new({ plant }).href}?line=40211-2`);
  await page.getByRole('textbox', { name: /^Quantity/ }).fill('250');
  await page.getByRole('button', { name: 'Create order' }).click();
  await page.getByRole('link', { name: 'Zoom to order on the Gantt' }).click();
  const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
  await expect(gantt.getByRole('row', { name: /^Not placed/ })).toContainText('N-1007.10');
  await expect(gantt).not.toHaveAttribute('aria-busy', 'true');
  return gantt;
}
