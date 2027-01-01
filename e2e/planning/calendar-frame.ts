// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { Page } from '@playwright/test';
import { expect } from '../fixtures.ts';

/** Seed plants have no clock. Start the pattern on Monday of the browser's UTC week. */
export async function fillFirstCalendar(page: Page) {
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  await page.getByLabel('Time zone', { exact: true }).fill('Europe/Stockholm');
  await page.getByLabel('Production day start').fill('06:00');
  await page.getByLabel('First Monday').fill(monday.toISOString().slice(0, 10));
}

/** Call before saving the first calendar on a fresh plant. Include its published
 * change in the initial frame so setup cannot restart a load or interrupt an edit. */
export async function includeFirstCalendarChange(page: Page, published: () => Promise<boolean>) {
  let awaitingCalendar = true;
  await page.route('**/graphql', async (route) => {
    if (awaitingCalendar && route.request().postDataJSON().operationName === 'TimelineFrame') {
      await expect.poll(published).toBe(true);
      awaitingCalendar = false;
    }
    return route.fallback();
  });
}
