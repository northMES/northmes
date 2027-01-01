// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from '../fixtures.ts';

// The axe check of ADR 0021 over the states of the two order lists (plan 07; design #687): the
// production orders list populated, with a filter menu open, with a filter and its chip, grouped by
// article, with Late only, and filtered to nothing; the customer orders list populated and with
// Late only. The lists read the fixture G1, so every state is the same in every run.

test.describe('the order lists', () => {
  test('ADR0021 previews an order by keyboard and restores the list at 320 px', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(planningLinks.orders({ plant }).href);
    const navigation = page.getByRole('button', { name: 'Open navigation' });
    await expect(navigation).toBeVisible();
    await expect.poll(() => navigation.evaluate((button) => button.getAnimations().length)).toBe(0);
    const checkState = async (label: string) => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        label,
      ).toBeLessThanOrEqual(0);
      await checkA11y(label);
    };
    const preview = page.getByRole('button', { name: 'Preview order 1001' });
    await expect(preview).toBeVisible();
    await checkState('production orders at 320 px');
    await page.getByRole('button', { name: 'Hide details' }).press('Enter');
    const show = page.getByRole('button', { name: 'Show details' });
    await expect(show).toBeVisible();
    await checkState('production orders with preview hidden at 320 px');
    await preview.press('Enter');
    await expect(page.getByRole('heading', { name: 'Bracket L 20-1001' })).toBeFocused();
    await expect(preview).toHaveAttribute('aria-current', 'true');
    await checkState('production order preview at 320 px');
    await page.goBack();
    await expect(show).toBeVisible();
    await expect(preview).toBeFocused();
    await expect(preview).toBeInViewport();
    await checkState('browser Back restored preview focus at 320 px');
    await preview.press('Enter');
    await expect(page.getByRole('heading', { name: 'Bracket L 20-1001' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(show).toBeVisible();
    await expect(preview).toBeFocused();
    await expect(preview).toBeInViewport();
    await checkState('keyboard focus restored to the order at 320 px');
  });

  test('ADR0021 each state of the production orders list passes the WCAG 2.2 AA rules', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(planningLinks.orders({ plant }).href);
    const table = page.getByRole('table', { name: 'Production orders' });
    await expect(table).toBeVisible();
    await expect(page.getByText(/^Example G1 ·/)).toBeVisible();
    await expect(table.locator('[data-order="1001"]')).toHaveCount(1);
    await checkA11y('the production orders list');
    await page.getByRole('button', { name: 'Hide details' }).click();
    await expect(page.getByRole('button', { name: 'Show details' })).toBeVisible();
    await checkA11y('production orders with details hidden');
    const preview = table.getByRole('button', { name: 'Preview order 1001' });
    await preview.click();
    await expect(page.getByRole('heading', { name: 'Bracket L 20-1001' })).toBeFocused();
    await checkA11y('the selected production order');
    await page.getByRole('button', { name: 'Back to list' }).click();
    await expect(preview).toBeFocused();
    const deadline = page.getByRole('combobox', { name: 'Deadline' });
    await deadline.selectOption('overdue');
    await expect(
      page.getByRole('heading', { name: 'No production orders match these filters' }),
    ).toBeVisible();
    await checkA11y('no overdue orders at the example clock');
    await deadline.selectOption('');
    await expect(table).toBeVisible();
    const density = page.getByRole('combobox', { name: 'Rows' });
    const row = table.locator('tr:has([data-order="1001"])');
    const compact = await row.evaluate((element) => element.getBoundingClientRect().height);
    await density.selectOption('roomy');
    expect(await row.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(
      compact,
    );
    await checkA11y('roomy production order rows');
    await density.selectOption('compact');

    // The filter menu's button, apart from the Article sort header.
    await page.locator('button[aria-haspopup="menu"]', { hasText: /^Article$/ }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: /^Bracket L/ })).toBeVisible();
    // The menu fades in; axe must read its colors once the transition has ended.
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await checkA11y('the Article filter menu open');
    await page.getByRole('menuitemcheckbox', { name: /^Bracket L/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Remove the article filter' })).toBeVisible();
    await expect(page).toHaveURL(/article=Bracket/);
    await checkA11y('a filter with its chip');
    await page.getByRole('button', { name: 'Clear filters' }).click();

    await page.getByRole('button', { name: 'Group by' }).click();
    await page.getByRole('menuitemradio', { name: 'Article' }).click();
    // The radio menu stays open after a choice; Escape closes it, and its backdrop must be gone
    // before the next click.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Bracket L/ })).toBeVisible();
    await expect(page).toHaveURL(/group=article/);
    // Escape returns focus to Group by. Check its tooltip at full opacity, then wait for
    // Late only to dismiss it before axe reads the filtered list (#927).
    const groupTooltip = page.getByRole('tooltip', { includeHidden: true });
    await expect(groupTooltip).toHaveText('Group by: Article');
    await expect(groupTooltip).toHaveCSS('opacity', '1');
    await checkA11y('the list grouped by article');

    await page.getByRole('checkbox', { name: 'Late only' }).click();
    await expect(page).toHaveURL(/late=1/);
    await expect(table.locator('[data-order="1003"]')).toHaveCount(1);
    // UI SDK keeps the empty tooltip shell mounted after its exit animation.
    await expect(groupTooltip).toBeHidden();
    await expect(groupTooltip).toBeEmpty();
    await checkA11y('Late only, grouped');

    await page.getByRole('searchbox', { name: 'Search production orders' }).fill('nothing here');
    await expect(
      page.getByRole('heading', { level: 2, name: 'No production orders match these filters' }),
    ).toBeVisible();
    await checkA11y('the list filtered to nothing');
  });

  test('ADR0021 each state of the customer orders list passes the WCAG 2.2 AA rules', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(planningLinks.customerOrders({ plant }).href);
    const table = page.getByRole('table', { name: 'Customer order lines' });
    await expect(table).toBeVisible();
    await expect(table.locator('[data-line]')).toHaveCount(7);
    await checkA11y('the customer orders list');

    await page.getByRole('button', { name: 'Actions for customer order 40208 line 1' }).click();
    await expect(page.getByRole('menuitem', { name: 'Open order' })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await checkA11y('the row menu of a supplied line');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    await page.getByRole('checkbox', { name: 'Late only' }).click();
    await expect(page).toHaveURL(/late=1/);
    await expect(table.locator('[data-line]')).toHaveCount(1);
    await checkA11y('Late only');
  });
});
