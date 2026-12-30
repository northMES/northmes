// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { Page } from '@playwright/test';
import { expect } from '../fixtures.ts';

/** Call before saving the first calendar on a fresh plant. Include its published
 * change in the initial frame so setup cannot restart a load or interrupt an edit. */
export async function includeFirstCalendarChange(page: Page) {
  let awaitingCalendar = true;
  await page.route('**/graphql', async (route) => {
    if (awaitingCalendar && route.request().postDataJSON().operationName === 'TimelineFrame') {
      await expect
        .poll(async () => {
          const reply = await route.fetch({
            postData: { query: '{ planningBoardChanges(after:"start") { changedJobOrderIds } }' },
          });
          return (await reply.json()).data?.planningBoardChanges?.changedJobOrderIds;
        })
        .toBeNull();
      awaitingCalendar = false;
    }
    return route.fallback();
  });
}
