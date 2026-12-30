// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import type { Page } from '@playwright/test';
import { devAdmin, devUsers } from '../scripts/stack/seed.mjs';
import { expect, plant, test } from './fixtures.ts';

// The content security policy under the overlays (ADR 0094, Confirmation). UI SDK adds its base
// CSS at run time as constructed style sheets, which `style-src 'self'` does not govern; a release
// that falls back to a <style> element or a style attribute is refused by the policy, and the page
// reports a securitypolicyviolation. The page fixture serves every document with the Argos rewrite
// of e2e/snapshot.ts, which allows inline styles, so this spec opens a context of its own and keeps
// the backend's header as it is. It takes no screenshots. It opens every overlay that ADR 0094's
// Confirmation names: tooltip, dropdown menu, sheet, dialog, select, combobox, alert dialog and
// popover. A UI SDK release that falls back to a <style> element fails here.

/** One securitypolicyviolation: the directive it broke, what was blocked and where. */
interface Violation {
  readonly directive: string;
  readonly blocked: string;
  readonly source: string;
}

declare global {
  interface Window {
    cspViolations?: Violation[];
  }
}

/** Signs the dev admin in on the sign-in page that href leads to, and waits for href. */
async function signIn(page: Page, href: string): Promise<void> {
  await page.goto(href);
  await page.getByLabel('Email').fill(devAdmin.email);
  await page.getByLabel('Password', { exact: true }).fill(devAdmin.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => url.pathname === new URL(href, url).pathname);
}

/** Opens href, and fails unless the backend served it with a policy that keeps style-src 'self'. */
async function open(page: Page, href: string): Promise<void> {
  const response = await page.goto(href);
  expect(response?.headers()['content-security-policy']).toMatch(/(^|; )style-src 'self'(;|$)/);
}

/**
 * The violations the open document has recorded, read after a frame and a task, so an event
 * that a violation just queued has been dispatched.
 */
function violationsOf(page: Page): Promise<Violation[]> {
  return page.evaluate(
    () =>
      new Promise<Violation[]>((resolve) => {
        requestAnimationFrame(() => setTimeout(() => resolve(window.cspViolations ?? []), 0));
      }),
  );
}

/** Fails the step when the open document recorded a violation. */
async function expectNoViolations(page: Page, overlay: string): Promise<void> {
  expect(await violationsOf(page), overlay).toEqual([]);
}

test("ADR0094 opening each overlay records no securitypolicyviolation under the backend's header", async ({
  browser,
  baseURL,
}, testInfo) => {
  // Eight screens and a sign-in in one test.
  test.slow();
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 720 },
    locale: 'en-US',
    timezoneId: 'UTC',
    // A client address of its own for each repeat and retry, apart from the page fixture's
    // 10.0.x.y and landing.spec.ts's 10.n.x.y, so the server's sign-in throttle of 3 in 10
    // seconds per client does not count this sign-in with theirs (#476).
    extraHTTPHeaders: {
      'x-forwarded-for': `10.200.${testInfo.repeatEachIndex % 256}.${testInfo.retry + 1}`,
    },
  });
  // Every document the context loads records its violations, before any of its own scripts run.
  await context.addInitScript(() => {
    const recorded: Violation[] = [];
    window.cspViolations = recorded;
    document.addEventListener('securitypolicyviolation', (event) => {
      recorded.push({
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
        source: `${event.sourceFile}:${event.lineNumber}`,
      });
    });
  });
  const page = await context.newPage();

  try {
    await signIn(page, coreLinks.articles({ plant }).href);

    await test.step('the listener records an inline style element that the policy refuses', async () => {
      await open(page, coreLinks.articles({ plant }).href);
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.textContent = 'body { outline: 0; }';
        document.head.append(style);
      });
      await expect
        .poll(async () => (await violationsOf(page)).map(({ directive }) => directive))
        .toEqual(['style-src-elem']);
      await page.evaluate(() => {
        window.cspViolations?.splice(0);
      });
    });

    await test.step('tooltip: the Settings button in the top bar', async () => {
      await page.getByRole('banner').getByRole('link', { name: 'Settings', exact: true }).hover();
      await expect(page.getByRole('tooltip').filter({ hasText: 'Settings' })).toBeVisible();
      await page.mouse.move(0, 0);
      await expectNoViolations(page, 'tooltip');
    });

    await test.step('dropdown menu: the user menu', async () => {
      await page.getByRole('button', { name: /, account$/ }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expectNoViolations(page, 'dropdown menu');
    });

    await test.step('sheet: the navigation sheet at 320 px', async () => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.getByRole('button', { name: 'Open navigation' }).click();
      const sheet = page.getByRole('dialog', { name: 'Navigation' });
      await expect(sheet).toHaveCSS('opacity', '1');
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await page.setViewportSize({ width: 1280, height: 720 });
      await expectNoViolations(page, 'sheet');
    });

    await test.step("dialog: the field picker of the board fields' hover list", async () => {
      await open(page, planningLinks.settings.boardFields({ plant }).href);
      const hover = page.getByRole('region', { name: 'Hover fields' });
      await hover.getByRole('radio', { name: `Set for ${plant}` }).click();
      await hover.getByRole('button', { name: 'Add hover fields' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add hover fields' });
      await expect(dialog).toHaveCSS('opacity', '1');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      // Cancel leaves the form clean, so the next page opens without the unsaved changes guard.
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByText('Changes not saved')).toHaveCount(0);
      await expectNoViolations(page, 'dialog');
    });

    await test.step('select: Start from on the new role page', async () => {
      await open(page, coreLinks.settings.roles.new({ plant }).href);
      await page.getByRole('combobox', { name: 'Start from' }).click();
      await expect(page.getByRole('option', { name: 'No role' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expectNoViolations(page, 'select');
    });

    await test.step("combobox: Role on the viewer's Add role page", async () => {
      await open(
        page,
        coreLinks.settings.users.user.addRole({ plant, userId: devUsers.viewer.id }).href,
      );
      await page.getByRole('combobox', { name: 'Role' }).click();
      await expect(page.getByRole('option').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expectNoViolations(page, 'combobox');
    });

    await test.step("alert dialog: Remove on the viewer's Access tab, cancelled", async () => {
      await open(
        page,
        coreLinks.settings.users.user({ plant, userId: devUsers.viewer.id }, { tab: 'access' })
          .href,
      );
      await page
        .getByRole('button', { name: /^Remove .+ at Plant A$/ })
        .first()
        .click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toHaveCSS('opacity', '1');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expectNoViolations(page, 'alert dialog');
    });

    await test.step('popover: a cluster on the planning board at the widest zoom', async () => {
      // At 0.15 px an hour a 24 px target spans almost a week, so job orders of fixture G1 that
      // run on one machine in the same week share a cluster.
      await open(page, `${planningLinks.board({ plant }).href}?zoom=0.15&from=2026-11-02`);
      const board = page.getByRole('grid', { name: /board/ });
      await expect(board).not.toHaveAttribute('aria-busy', 'true');
      const cluster = board.locator('[role="gridcell"][aria-haspopup="dialog"]').first();
      await cluster.focus();
      await page.keyboard.press('Enter');
      await expect(cluster).toHaveAttribute('aria-expanded', 'true');
      const popover = page.getByRole('dialog');
      await expect(popover).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      await expectNoViolations(page, 'popover');
    });
  } finally {
    await context.close();
  }
});
