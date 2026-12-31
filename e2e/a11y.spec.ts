// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { expect, plant, test } from './fixtures.ts';

// The axe check of ADR 0021 that every spec runs on the page states it reaches (#506).

test.describe('the accessibility check', () => {
  test('#1382 production orders stay readable when the system or viewer switches themes', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(planningLinks.orders({ plant }).href);
    const table = page.getByRole('table', { name: 'Production orders' });
    await expect(table.locator('[data-order="1001"]')).toBeVisible();
    const root = page.locator('html');
    await expect(root).toHaveCSS('color-scheme', 'light');
    await checkA11y('production orders in system light');

    // Hold the first frame so axe sees any old text on the new surface even on a slow runner.
    await page.evaluate(() => {
      document.addEventListener('transitionrun', (event) => {
        if (!(event.target instanceof Element) || !event.target.closest('main')) return;
        for (const animation of event.target.getAnimations()) {
          if (
            animation instanceof CSSTransition &&
            animation.transitionProperty.endsWith('color')
          ) {
            animation.pause();
            animation.currentTime = 0;
          }
        }
      });
    });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await checkA11y('production orders as the system switches to dark');

    await page.getByRole('button', { name: /, account$/ }).click();
    await checkA11y('the account menu in system dark');
    await page.getByRole('menuitemradio', { name: 'Light' }).click();
    await expect(root).toHaveCSS('color-scheme', 'light');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await checkA11y('production orders as the viewer switches to light');

    // The row still responds to hover. The listener above keeps its transition observable.
    const row = table.getByRole('row').filter({ has: page.locator('[data-order="1001"]') });
    await row.hover();
    await expect
      .poll(() =>
        row.evaluate((element) =>
          element
            .getAnimations()
            .some(
              (animation) =>
                animation instanceof CSSTransition &&
                animation.transitionProperty === 'background-color',
            ),
        ),
      )
      .toBe(true);
  });

  test('ADR0021 a WCAG 2.2 AA violation on an app page fails the check and names the rule', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(coreLinks.articles({ plant }).href);
    await expect(page.getByRole('heading', { level: 1, name: 'Articles' })).toBeVisible();

    await page.locator('main').evaluate((main) => {
      const button = document.createElement('button');
      button.type = 'button';
      main.append(button);
    });

    await expect(checkA11y('the articles list with a button without a name')).rejects.toThrow(
      /button-name/,
    );
  });
});
