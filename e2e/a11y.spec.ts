// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import type { Page } from '@playwright/test';
import { expect, plant, test } from './fixtures.ts';

// Wait for the browser to deliver the media change before checking that a choice still holds.
async function changeScheme(page: Page, colorScheme: 'dark' | 'light') {
  const signal = await page.evaluateHandle(() => ({
    changed: new Promise<boolean>((resolve) => {
      matchMedia('(prefers-color-scheme: dark)').addEventListener(
        'change',
        (event) => resolve(event.matches),
        { once: true },
      );
    }),
  }));
  await page.emulateMedia({ colorScheme });
  expect(await signal.evaluate(({ changed }) => changed)).toBe(colorScheme === 'dark');
  await signal.dispose();
}

test.describe('the accessibility check', () => {
  test('#1382 opening a plant adopts the saved theme and stops following the system', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn('/');
    await expect(page.getByRole('heading', { name: 'Your plants' })).toBeVisible();
    const root = page.locator('html');
    await expect(root).toHaveCSS('color-scheme', 'light');
    // Another tab saved a choice while this one was on the plant picker.
    await page.evaluate(() => localStorage.setItem('northmes-theme', 'dark'));
    await page.locator(`main a[href="${coreLinks.dashboard({ plant }).href}"]`).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await changeScheme(page, 'dark');
    await changeScheme(page, 'light');
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await checkA11y('Dashboard with a saved dark theme on a light system');
  });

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
    await changeScheme(page, 'dark');
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await checkA11y('production orders as the system switches to dark');

    await page.getByRole('button', { name: /, account$/ }).click();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await checkA11y('the account menu in system dark');
    const light = page.getByRole('menuitemradio', { name: 'Light' });
    await changeScheme(page, 'light');
    await expect(light).toBeChecked();
    await checkA11y('the open account menu after the system switches to light');
    await changeScheme(page, 'dark');
    await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();
    await light.click();
    await expect(root).toHaveCSS('color-scheme', 'light');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await checkA11y('production orders as the viewer switches to light');
    await changeScheme(page, 'light');
    await changeScheme(page, 'dark');
    await expect(root).toHaveCSS('color-scheme', 'light');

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
