// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';

test.use({ volumeOrders: 'quiet-week' });

test('#1116 navigate a quiet week by keyboard and filter to one of 1,250 orders placed elsewhere', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(
    planningLinks.board({ plant }, { source: 'plant', zoom: 'week', from: '2030-01-07' }).href,
  );
  await fillFirstCalendar(page);
  await page.getByRole('button', { name: 'Save plant calendar' }).press('Enter');
  const board = page.getByRole('grid', { name: /board/ });
  const placed = board.getByRole('gridcell', { name: /HERE\.10/ });
  const waiting = board.getByRole('row', { name: /^Not placed/ });
  const unplaced = waiting.getByRole('gridcell', { name: /WAIT\.10/ });
  await expect(placed).toBeInViewport();
  await expect(unplaced).toBeVisible();
  await expect(waiting.getByRole('gridcell')).toHaveCount(1);
  await placed.press('ArrowUp');
  await expect(unplaced).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(placed).toBeFocused();
  await expect(page.getByRole('tooltip').filter({ hasText: 'HERE.10' })).toHaveCSS('opacity', '1');
  await checkA11y('Quiet week with a placed job and an unplaced job');

  await page.getByRole('searchbox', { name: 'Filter orders' }).fill('FAR-1250');
  await expect(board.getByRole('gridcell', { name: /FAR-1250\.10/ })).toBeInViewport();
  await expect(unplaced).toHaveCount(0);
  await checkA11y('Board filtered to a saved job outside the opening week');
});
