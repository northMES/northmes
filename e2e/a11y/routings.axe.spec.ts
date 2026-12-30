// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { expect, plant, test } from '../fixtures.ts';

// The axe check of ADR 0021 over the routing pages (design #729, RO1 to RO8): the routings list,
// the routing of Bracket L with its planned duration panel, the edit form of operation 20, and the
// loading, empty, failed and no-access states of each of the three. The pages read the fixture G1, so
// every state is the same in every run; the preview key opens the states on mock data.

/** An href with a search. */
function withSearch(href: string, search: Record<string, string>): string {
  return `${href}?${new URLSearchParams(search).toString()}`;
}

test.describe('the routing pages', () => {
  test('#729 ADR0021 each state of the routing pages passes the WCAG 2.2 AA rules', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(withSearch(coreLinks.routings({ plant }).href, { preview: 'g1' }));
    await expect(page.getByRole('table', { name: 'Routings' })).toBeVisible();
    await checkA11y('the routings list');

    const bracket = coreLinks.routings.routing({ plant, articleNumber: '20-1001' }).href;
    await page.goto(withSearch(bracket, { preview: 'g1' }));
    await expect(page.getByRole('heading', { level: 1, name: 'Bracket L' })).toBeVisible();
    await expect(
      page.getByRole('group', { name: 'Planned duration of operation 20' }),
    ).toBeVisible();
    await checkA11y('the routing of Bracket L');

    // A From the ERP mark opens its label and reason on hover, and Escape closes it.
    await page.getByRole('button', { name: 'From the ERP' }).first().hover();
    const reason = page.getByRole('dialog', { name: 'From the ERP' });
    await expect(reason).toBeVisible();
    await expect(reason).toContainText('The ERP sent this value. Change it in the ERP.');
    await expect(reason).toHaveCSS('opacity', '1');
    await checkA11y('a From the ERP mark open');
    await page.keyboard.press('Escape');
    await expect(reason).toHaveCount(0);

    // At 320 px the wide tables scroll sideways in their own focusable regions.
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(withSearch(bracket, { preview: 'g1' }));
    await expect(
      page.getByRole('region', { name: 'Allowed machines of operation 20, scrolls sideways' }),
    ).toBeVisible();
    await checkA11y('the routing of Bracket L at 320 px');
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(
      withSearch(
        coreLinks.routings.routing.editOperation({
          plant,
          articleNumber: '20-1001',
          sequence: '20',
        }).href,
        { preview: 'g1' },
      ),
    );
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit operation 20 Mill' }),
    ).toBeVisible();
    await checkA11y('the edit form of a routing operation');
    const preview = withSearch(bracket, { preview: 'g1' });
    await expect(page.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', preview);
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
    await trail.getByRole('link', { name: 'Bracket L', exact: true }).click();
    await expect(page).toHaveURL(preview);
    await trail.getByRole('link', { name: 'Routings', exact: true }).click();
    await expect(page).toHaveURL(withSearch(coreLinks.routings({ plant }).href, { preview: 'g1' }));

    await page.goto(withSearch(bracket, { preview: 'loading' }));
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await checkA11y('a routing loading', { busy: true });

    await page.goto(withSearch(bracket, { preview: 'empty' }));
    await expect(
      page.getByRole('heading', { level: 2, name: 'This article has no routing' }),
    ).toBeVisible();
    await checkA11y('an article without a routing');

    await page.goto(withSearch(bracket, { preview: 'error' }));
    await expect(
      page.getByRole('heading', { level: 2, name: 'Could not load the routing' }),
    ).toBeVisible();
    await checkA11y('a routing failed');

    await page.goto(withSearch(bracket, { preview: 'forbidden' }));
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'You need the permission to read routings at this plant',
      }),
    ).toBeVisible();
    await checkA11y('a routing without access');

    // The register and the edit form take the same preview key, each with its own titles.
    const register = coreLinks.routings({ plant }).href;
    const operation20 = coreLinks.routings.routing.editOperation({
      plant,
      articleNumber: '20-1001',
      sequence: '20',
    }).href;
    const states = [
      {
        page: 'the routings list',
        href: register,
        empty: 'No routings yet',
        error: 'Could not load routings',
        forbidden: 'You need the permission to read routings at this plant',
      },
      {
        page: 'the edit form of a routing operation',
        href: operation20,
        empty: 'This operation does not exist or you cannot see it',
        error: 'Could not load the operation',
        forbidden: 'You need the permission to change routings at this plant',
      },
    ];
    for (const each of states) {
      await page.goto(withSearch(each.href, { preview: 'loading' }));
      await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
      await checkA11y(`${each.page} loading`, { busy: true });

      for (const preview of ['empty', 'error', 'forbidden'] as const) {
        await page.goto(withSearch(each.href, { preview }));
        await expect(page.getByRole('heading', { level: 2, name: each[preview] })).toBeVisible();
        await checkA11y(`${each.page}, ${preview}`);
      }
    }
  });
});
