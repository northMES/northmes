// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { Page } from '@playwright/test';
import { expect } from '../fixtures.ts';

/** #1384 Discard only the second job of the G1 cascade, then undo that action. */
export async function discardAndUndo(
  page: Page,
  checkA11y: (state: string) => Promise<void>,
  timeline: 'board' | 'Gantt',
) {
  const drawer = page.getByRole('dialog', { name: /My draft/ });
  const first = drawer.getByRole('button', { name: 'Discard move of 1001.10', exact: true });
  const second = drawer.getByRole('button', { name: 'Discard move of 1001.20', exact: true });
  await expect(first).toBeVisible();
  await first.press('Tab');
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(drawer.getByRole('button', { name: 'Undo' })).toBeFocused();
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await expect(page.locator('#announcer-polite')).toHaveText('Discarded move of 1001.20.');
  await checkA11y(`One job left after Discard on the ${timeline}`);
  await page.keyboard.press('Space');
  await expect(second).toBeFocused();
  await expect(first).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Redo' })).toBeEnabled();
  await checkA11y(`Both jobs after Undo on the ${timeline}`);
}
