// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import type { Locator, Page } from '@playwright/test';
import { allPagesHref } from '../apps/web/src/shell/shell-pages.ts';
import { expect, plant, test } from './fixtures.ts';

// The design rules that only a browser's layout shows, read from computed style and the boxes it
// lays out (docs/agents/testing.md, Assert what the user sees or does): the D1 two-tone focus
// ring, the D2 menu item focus, the 24 px targets of WCAG 2.5.8, the sidebar without rules, the
// D1 block text of the Gantt and the board, the block outlines and the sticky parts of the Gantt.
// The unit tests keep the roles, names and states of the same controls.

/** The least width and height of a target, the value of --nm-target-min (WCAG 2.5.8). */
const targetMinPx = 24;

/** A transparent background, as computed style reports it. */
const transparent = 'rgba(0, 0, 0, 0)';

/** Pure black, as computed style reports the token oklch(0 0 0) or its sRGB value. */
const black = /^(rgb\(0, 0, 0\)|oklch\(0 0 0\))$/;

/** The computed values of these style properties of an element, by property. */
function styleOf(locator: Locator, properties: readonly string[]): Promise<Record<string, string>> {
  return locator.evaluate((element, names) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]));
  }, properties);
}

/**
 * The D1 two-tone focus ring of app.css on a focused control: the 2 px outline 2 px out in
 * --focus-outline, and the 2 px band in --focus-ring that touches the control.
 */
async function expectTwoToneRing(locator: Locator) {
  await expect(locator).toBeFocused();
  const style = await styleOf(locator, [
    'outline-style',
    'outline-width',
    'outline-offset',
    'box-shadow',
  ]);
  expect(style['outline-style']).toBe('solid');
  expect(style['outline-width']).toBe('2px');
  expect(style['outline-offset']).toBe('2px');
  expect(style['box-shadow']).toMatch(/\) 0px 0px 0px 2px$/);
}

/**
 * The D2 focus of a menu item: a 2 px outline inset 2 px, no band outside the item, and the
 * --accent fill.
 */
async function expectInsetMenuFocus(locator: Locator) {
  await expect(locator).toBeFocused();
  await expect(locator).toHaveAttribute('role', /^menuitem/);
  const style = await styleOf(locator, [
    'outline-style',
    'outline-width',
    'outline-offset',
    'box-shadow',
    'background-color',
  ]);
  expect(style['outline-style']).toBe('solid');
  expect(style['outline-width']).toBe('2px');
  expect(style['outline-offset']).toBe('-2px');
  // No band: shadow-none computes to none, or to Tailwind's chain of transparent shadows.
  expect(style['box-shadow']).toMatch(/^(none|(rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?)+)$/);
  expect(style['background-color']).not.toBe(transparent);
}

/** Every link among these is a target at least targetMinPx wide and high. */
async function expectTargets(links: Locator) {
  const count = await links.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const link = links.nth(index);
    const box = await link.boundingBox();
    const name = (await link.textContent()) ?? '';
    expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(targetMinPx);
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(targetMinPx);
  }
}

/**
 * The rules drawn inside a sidebar's nav, Main: the separators, and the border widths of its
 * header, footer and nested lists, which D1 draws without a rule.
 */
function rulesIn(nav: Locator) {
  return nav.evaluate((element) => {
    const separators = element.querySelectorAll(
      '[role="separator"], [data-sidebar="separator"]',
    ).length;
    const borders = ['header', 'footer', 'menu-sub'].flatMap((part) =>
      [...element.querySelectorAll(`[data-sidebar="${part}"]`)].map((each) => {
        const style = getComputedStyle(each);
        return `${part} ${style.borderTopWidth} ${style.borderBottomWidth} ${style.borderLeftWidth} ${style.borderRightWidth}`;
      }),
    );
    return { separators, borders };
  });
}

/** The nav draws no rule: no separator, and its header, footer and nested lists have no border. */
async function expectNoRules(nav: Locator) {
  const rules = await rulesIn(nav);
  expect(rules.separators).toBe(0);
  expect(rules.borders.length).toBeGreaterThanOrEqual(2);
  for (const border of rules.borders) expect(border).toMatch(/ 0px 0px 0px 0px$/);
}

/** The computed colour of a probe painted with a CSS colour, such as var(--info-subtle). */
function paint(page: Page, color: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = value;
    document.body.append(probe);
    const painted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return painted;
  }, color);
}

/** A planning page of the seed plant with its search. */
function planningHref(page: 'gantt' | 'board', search: Record<string, string>): string {
  return `${planningLinks[page]({ plant }).href}?${new URLSearchParams(search).toString()}`;
}

/** Puts the page in the D1 dark theme, as the theme switch does, or back in the light one. */
function setTheme(locator: Locator, theme: 'light' | 'dark') {
  return locator.evaluate((_, value) => {
    if (value === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
}

test.describe('the design rules from computed style', () => {
  test('D2 PL5 sidebar labels render at full contrast before the first toggle', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    // Record fades from the first paint, even if they finish before axe reads the page.
    await page.addInitScript(() => {
      document.addEventListener('transitionrun', (event) => {
        const target = event.target;
        if (
          event.propertyName === 'opacity' &&
          target instanceof HTMLElement &&
          target.closest('nav[aria-label="Main"]')
        ) {
          target.dataset.faded = 'true';
        }
      });
    });
    await signIn(allPagesHref(plant));
    const nav = page.getByRole('navigation', { name: 'Main', exact: true });
    await expect(nav.getByRole('button', { name: /, switch plant$/ })).toBeVisible();
    await expect(nav.getByRole('button', { name: /, account$/ })).toBeVisible();
    await checkA11y('All pages before the first sidebar toggle');
    expect(await nav.locator('[data-faded]').allTextContents()).toEqual([]);
  });

  test('D2 PL6 the rail keeps the sidebar icons in place and the links keyboard accessible', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(allPagesHref(plant));
    const nav = page.getByRole('navigation', { name: 'Main', exact: true });
    const switcher = nav.getByRole('button', { name: /, switch plant$/ });
    const dashboard = nav.getByRole('link', { name: 'Dashboard' });
    const group = nav.getByRole('button', { name: 'Master data' });
    const board = nav.getByRole('link', { name: 'Planning board' });
    const account = nav.getByRole('button', { name: /, account$/ });
    const rows = [switcher, dashboard, group, board, account];
    const positions = () =>
      Promise.all(
        rows.map((row) =>
          row.evaluate((element) => {
            const icon = element.firstElementChild?.getBoundingClientRect();
            if (!icon) throw new Error('Missing sidebar icon');
            return [icon.x + icon.width / 2, icon.y + icon.height / 2];
          }),
        ),
      );
    await expect(board).toBeVisible();
    const expanded = await positions();
    for (const row of rows) {
      const label = row.locator(':scope > span:last-of-type');
      expect((await label.boundingBox())?.x).toBe(56);
    }
    for (const row of [switcher, group, account]) {
      const chevron = row.locator('svg:last-child');
      expect(
        await chevron.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return box.x + box.width / 2;
        }),
      ).toBe(223);
    }
    await page.getByRole('button', { name: 'Collapse sidebar' }).press('Enter');
    await expect(nav).toHaveCSS('width', '63px'); // 64 px including the outer border.
    expect(await positions()).toEqual(expanded);
    await expect(dashboard.getByText('Dashboard')).toHaveCSS('opacity', '0');
    for (const [x] of expanded) expect(x).toBe(32);
    await switcher.focus();
    await page.keyboard.press('Tab');
    await expectTwoToneRing(dashboard);
    await checkA11y('All pages with keyboard focus on the rail');
    await page.getByRole('button', { name: 'Expand sidebar' }).press('Enter');
    await expect(dashboard.getByText('Dashboard')).toHaveCSS('opacity', '1');
    expect(await positions()).toEqual(expanded);
  });

  test('D2 PL6 an open group keeps the next module in place and the short rail scrolls without motion', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 480 });
    await signIn(coreLinks.articles({ plant }).href);
    const nav = page.getByRole('navigation', { name: 'Main', exact: true });
    // Tools joins the open group once the plant permissions arrive.
    await expect(nav.getByRole('link', { name: 'Tools' })).toBeVisible();
    const board = nav.getByRole('link', { name: 'Planning board' });
    const top = (await board.boundingBox())?.y;
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(nav.getByRole('button', { name: 'Master data' })).toHaveAttribute(
      'aria-haspopup',
      'menu',
    );
    expect((await board.boundingBox())?.y).toBe(top);
    await expect(page.locator('[data-slot="sidebar-inner"]')).toHaveCSS(
      'transition-duration',
      '0s',
    );
    await expect(board.getByText('Planning board')).toHaveCSS('transition-duration', '0s');
    const last = nav.getByRole('link', { name: 'Release orders' });
    await expect(last).not.toBeInViewport();
    await board.hover();
    await page.mouse.wheel(0, 500);
    await expect(last).toBeInViewport({ ratio: 1 });
    await checkA11y('The scrolled rail with Master data in a flyout');
  });

  test('WCAG 2.5.8 every link of the plant list and of All pages is a target at least 24 px wide and high', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Your plants' })).toBeVisible();
    await expectTargets(page.getByRole('main').getByRole('link'));

    await page.goto(allPagesHref(plant));
    await expect(page.getByRole('heading', { level: 1, name: 'All pages' })).toBeVisible();
    await expectTargets(page.getByRole('main').getByRole('link'));
    await checkA11y('All pages');
  });

  test('D1 the sidebar marks the current entry and a closed group that holds it, shows the two-tone ring on a nested entry, and draws no rule, labelled, as the rail or as the sheet', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(coreLinks.articles({ plant }).href);
    await expect(page.getByRole('heading', { level: 1, name: 'Articles' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Main' });
    const masterData = nav.getByRole('button', { name: 'Master data' });
    const articles = nav.getByRole('link', { name: 'Articles' });
    const articleGroups = nav.getByRole('link', { name: 'Article groups' });

    // The current entry alone is filled, in --sidebar-primary. Dashboard, the entry at the plant
    // root, is neither current nor filled on a page under the root (#873).
    await expect(articles).toHaveAttribute('aria-current', 'page');
    const current = await styleOf(articles, ['background-color']);
    const other = await styleOf(articleGroups, ['background-color']);
    expect(other['background-color']).toBe(transparent);
    expect(current['background-color']).not.toBe(transparent);
    const dashboard = nav.getByRole('link', { name: 'Dashboard' });
    await expect(dashboard).not.toHaveAttribute('aria-current');
    expect((await styleOf(dashboard, ['background-color']))['background-color']).toBe(transparent);

    // Keyboard focus on a nested entry draws the ring of app.css.
    await masterData.focus();
    await page.keyboard.press('Tab');
    await expectTwoToneRing(articles);

    // No rule between the groups, under the plant switcher, above the user button or along the
    // nested entries.
    expect((await rulesIn(nav)).borders).toContain('menu-sub 0px 0px 0px 0px');
    await expectNoRules(nav);

    // A closed group that holds the current page keeps aria-current and takes the --sidebar-accent
    // mark it had not while open.
    expect((await styleOf(masterData, ['background-color']))['background-color']).toBe(transparent);
    await masterData.click();
    await expect(masterData).toHaveAttribute('aria-expanded', 'false');
    await expect(masterData).toHaveAttribute('aria-current', 'true');
    expect((await styleOf(masterData, ['background-color']))['background-color']).not.toBe(
      transparent,
    );

    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await expectNoRules(nav);
    await expect
      .poll(() => nav.evaluate((el) => el.getAnimations({ subtree: true }).length))
      .toBe(0);
    await checkA11y('the articles list with the sidebar as the rail');

    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const sheet = page.getByRole('dialog', { name: 'Navigation' });
    await expect(sheet).toBeVisible();
    // The sheet fades in; axe reads its text against the scrim until it has (#867).
    await expect(sheet).toHaveCSS('opacity', '1');
    await expectNoRules(sheet.getByRole('navigation', { name: 'Main' }));
    const mobileDashboard = sheet.getByRole('link', { name: 'Dashboard' });
    expect((await mobileDashboard.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(mobileDashboard.getByText('Dashboard')).toHaveCSS('opacity', '1');
    await checkA11y('the navigation sheet at 320 px');
  });

  test('D1 a checkbox shows the two-tone ring on keyboard focus', async ({ page, signIn }) => {
    await signIn(coreLinks.articleGroups({ plant }).href);
    const checkbox = page.getByRole('checkbox', { name: 'Show archived' });
    await expect(checkbox).toBeVisible();

    // Focus arrives by keyboard: back one stop, then forward onto the checkbox.
    await checkbox.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');

    await expectTwoToneRing(checkbox);
  });

  test('#728 #729 D1 WCAG 2.5.8 a read-only mark is a target at least 24 px wide and high, shows the two-tone ring on keyboard focus and draws its tone from the data attribute the unit tests read', async ({
    page,
    signIn,
  }) => {
    const bracket = coreLinks.routings.routing({ plant, articleNumber: '20-1001' }).href;
    await signIn(`${bracket}?preview=g1`);
    const main = page.getByRole('main');
    const marks = main.getByRole('button', { name: 'From the ERP' });
    await expect(marks.first()).toBeVisible();
    await expectTargets(marks);

    // Focus arrives by keyboard: back one stop, then forward onto the routing legend's lock.
    const mark = marks.first();
    await mark.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expectTwoToneRing(mark);

    await expect(mark).toHaveAttribute('data-mark-tone', 'neutral');
    await expect(mark).toHaveCSS('color', await paint(page, 'var(--muted-foreground)'));

    const kept = main.getByRole('button', { name: 'Kept in NorthMES' });
    await expectTargets(kept);
    await expect(kept.first()).toHaveAttribute('data-mark-tone', 'warning');
    await expect(kept.first()).toHaveCSS('color', await paint(page, 'var(--warning)'));
  });

  test("ui-222 DE1 the sections of a record page stack 16 px apart, a section's first block sits 16 px under its heading row, and the footnote sits 16 px under the last section", async ({
    page,
    signIn,
  }) => {
    await signIn(coreLinks.tools.new({ plant }).href);
    await page.getByLabel('Code').fill('T-DE1');
    await page.getByLabel('Name', { exact: true }).fill('Mould');
    await page.getByRole('button', { name: 'Save tool' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tool T-DE1' })).toBeVisible();
    const main = page.getByRole('main');
    const tool = main.getByRole('region', { name: 'Tool', exact: true });
    const scope = main.getByRole('region', { name: 'Scope' });
    const footnote = main.getByText(/^Editing the code or name/);
    await expect(footnote).toBeVisible();

    // The gap under a box: the next box's top minus the box's bottom.
    const gapUnder = async (above: Locator, below: Locator) => {
      const [top, bottom] = await Promise.all([above.boundingBox(), below.boundingBox()]);
      if (top === null || bottom === null) throw new Error('A box is not laid out');
      return Math.round(bottom.y - (top.y + top.height));
    };
    expect(await gapUnder(tool, scope), 'between the sections').toBe(16);
    expect(await gapUnder(scope, footnote), 'under the last section').toBe(16);
    const headingRow = tool.locator(':scope > div').first();
    const firstBlock = tool.locator(':scope > dl');
    expect(await gapUnder(headingRow, firstBlock), 'under the heading row').toBe(16);
  });

  test('D2 a checkbox, radio and plain menu item show the inset focus outline on --accent, and a numeric column aligns its header and cells to the end', async ({
    page,
    signIn,
  }) => {
    await signIn(planningLinks.orders({ plant }).href);
    const table = page.getByRole('table', { name: 'Production orders' });
    await expect(table.locator('[data-order="1001"]')).toHaveCount(1);

    const headers = table.getByRole('columnheader');
    const names = await headers.allTextContents();
    const quantity = names.findIndex((name) => name.startsWith('Quantity'));
    expect(quantity).toBeGreaterThan(0);
    const quantityHeader = headers.nth(quantity);
    const quantityCell = table
      .locator('tr:has([data-order="1001"])')
      .locator('th, td')
      .nth(quantity);
    await expect(quantityHeader).toHaveCSS('text-align', 'end');
    await expect(quantityCell).toHaveCSS('text-align', 'end');

    // The Group by and Columns icons in the header row are 24 px targets (WCAG 2.5.8, #875).
    await expectTargets(table.getByRole('button', { name: /^(Columns|Group by)/ }));
    const orderLinks = table.locator('a[data-order]');
    await expectTargets(orderLinks);
    const minimum = await orderLinks
      .first()
      .evaluate((link) => getComputedStyle(link).getPropertyValue('--nm-target-min').trim());
    await expect(orderLinks.first()).toHaveCSS('min-width', minimum);
    await expect(orderLinks.first()).toHaveCSS('min-height', minimum);

    const focused = page.locator(':focus');
    // The Article filter's menu holds checkbox items; the filter button, apart from the sort header.
    await page.locator('button[aria-haspopup="menu"]', { hasText: /^Article$/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(focused).toHaveAttribute('role', 'menuitemcheckbox');
    await expectInsetMenuFocus(focused);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    // Group by holds radio items.
    await page.getByRole('button', { name: 'Group by' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(focused).toHaveAttribute('role', 'menuitemradio');
    await expectInsetMenuFocus(focused);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    // The user menu opens on its theme radio items; End reaches Sign out, a plain item.
    await page.getByRole('button', { name: /, account$/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(focused).toHaveAttribute('role', 'menuitemradio');
    await page.keyboard.press('End');
    await expect(focused).toHaveText('Sign out');
    await expect(focused).toHaveAttribute('role', 'menuitem');
    await expectInsetMenuFocus(focused);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('plan 18 the Gantt draws block text in pure black in both themes, the 3 px selection bar, the chain outline dashed and further in than the locked one, and keeps its header and tree pane sticky', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(planningHref('gantt', { zoom: 'week', from: '2026-11-02', order: 'po-1001' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');
    const block = (id: string) => gantt.locator(`[data-block="${id}"]`);

    // GT1: every block of the selected order carries the 3 px bar; the others their 1 px border.
    expect((await styleOf(block('jo-1001-10'), ['border-top-width']))['border-top-width']).toBe(
      '3px',
    );
    expect((await styleOf(block('jo-1001-20'), ['border-top-width']))['border-top-width']).toBe(
      '3px',
    );
    expect((await styleOf(block('jo-1003-10'), ['border-top-width']))['border-top-width']).toBe(
      '1px',
    );

    // The time header (row 1) and the tree pane stay in view while
    // the grid scrolls. Read before any screenshot: the Argos full-page capture turns sticky
    // elements static (e2e/snapshot.ts).
    const header = gantt.locator('[role="row"][aria-rowindex="1"]');
    await expect(header).toHaveCSS('position', 'sticky');
    await expect(gantt.getByRole('row', { name: /^Not placed/ })).toHaveCount(0);
    await expect(header.locator('[data-tree-pane]')).toHaveCSS('position', 'sticky');

    // D1: block text in pure black on the order color, in the light and the dark theme.
    expect((await styleOf(block('jo-1001-10'), ['color'])).color).toMatch(black);
    await setTheme(gantt, 'dark');
    expect((await styleOf(block('jo-1001-10'), ['color'])).color).toMatch(black);
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    await checkA11y('the Gantt in the dark theme');
    // #882: a block's text lines carry the order color behind them, as wide as the text, so they
    // read over a hollow segment in the dark theme and the hollow shows beside them; the locked
    // outline stays above the text; the deadline label has a plain background in the dark theme too.
    const text = gantt.locator('[data-block="jo-1001-10"] [data-block-text]').first();
    const blockBackground = (await styleOf(block('jo-1001-10'), ['background-color']))[
      'background-color'
    ];
    expect((await styleOf(text, ['background-color']))['background-color']).toBe(blockBackground);
    expect(blockBackground).not.toBe(transparent);
    await expect(gantt.locator('[data-outside-label="jo-1006-10"]')).toContainText('1006.10');
    await block('jo-1002-10').scrollIntoViewIfNeeded();
    const lockedOnTop = await block('jo-1002-10').evaluate((element) => {
      const outline = element.querySelector<HTMLElement>('[data-locked-outline]');
      if (outline === null) return false;
      // The outline lets the pointer through, which elementFromPoint honours, so it takes the
      // pointer for this one reading; 4 px below the top edge is the 1 px border, then the
      // outline's 2 px band from inset 2 px.
      outline.style.pointerEvents = 'auto';
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + 4);
      outline.style.pointerEvents = '';
      return hit === outline;
    });
    expect(lockedOnTop).toBe(true);
    await page.goto(planningHref('gantt', { zoom: 'day', from: '2026-11-06' }));
    await setTheme(gantt, 'dark');
    const hollowed = block('jo-1006-10');
    const textBox = await hollowed.locator('[data-block-text]').first().boundingBox();
    const hollowedBox = await hollowed.boundingBox();
    expect(textBox?.width ?? 0).toBeLessThan(hollowedBox?.width ?? 0);
    await setTheme(gantt, 'light');
    await page.goto(planningHref('gantt', { zoom: 'day', from: '2026-11-04' }));
    await setTheme(gantt, 'dark');
    const deadlineLabel = gantt.locator('[data-marker="deadline"] [data-marker-label]').first();
    expect((await styleOf(deadlineLabel, ['background-color']))['background-color']).not.toBe(
      transparent,
    );
    await setTheme(gantt, 'light');

    // WCAG 1.4.1: the chain outline is dashed and sits further in than the locked outline, so the
    // two differ in shape. The chain of 1003 holds 1003.10; 1002.10 is locked.
    await page.goto(
      planningHref('gantt', { zoom: 'week', from: '2026-11-02', order: 'po-1003', chain: '1' }),
    );
    const drawer = page.locator('[role="dialog"][data-details-drawer]');
    await expect(drawer).toBeVisible();
    // The modal drawer keeps the grid behind it out of the role query; its styles are computed still.
    const grid = page.locator('[role="treegrid"]');
    await setTheme(grid, 'dark');
    await expect(grid.locator('[data-block="jo-1003-10"] [data-chain-outline]')).not.toHaveCSS(
      'filter',
      'none',
    );
    await setTheme(grid, 'light');
    const outlines = await grid.evaluate((element) => {
      const outlineOf = (blockId: string, kind: string) => {
        const block = element.querySelector(`[data-block="${blockId}"]`);
        const outline = block?.parentElement?.querySelector(`[data-${kind}-outline]`);
        if (block == null || outline == null) return undefined;
        return {
          style: getComputedStyle(outline).borderTopStyle,
          inset: outline.getBoundingClientRect().left - block.getBoundingClientRect().left,
        };
      };
      return { chain: outlineOf('jo-1003-10', 'chain'), locked: outlineOf('jo-1002-10', 'locked') };
    });
    expect(outlines.chain?.style).toBe('dashed');
    expect(outlines.locked?.style).toBe('solid');
    expect(outlines.chain?.inset ?? 0).toBeGreaterThan(outlines.locked?.inset ?? 0);
  });

  test('plan 07 the board draws block text in pure black in both themes, and a group button is at least 24 px high', async ({
    page,
    signIn,
  }) => {
    await signIn(planningHref('board', { zoom: 'week', from: '2026-11-02' }));
    const board = page.getByRole('grid', { name: /board/ });
    await expect(board).toBeVisible();
    await expect(board).not.toHaveAttribute('aria-busy', 'true');
    const cell = board.locator('[role="gridcell"][data-job-order="1001.10"]');
    await expect(cell).toBeVisible();

    expect((await styleOf(cell, ['color'])).color).toMatch(black);
    await setTheme(board, 'dark');
    expect((await styleOf(cell, ['color'])).color).toMatch(black);
    await setTheme(board, 'light');

    const group = page.getByRole('button', { name: 'Collapse Machining' });
    const box = await group.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(targetMinPx);
  });

  test('D1 a status badge draws its tone and a calendar shift its colour from the data attribute the unit tests read', async ({
    page,
    signIn,
  }) => {
    await signIn(planningLinks.orders({ plant }).href);
    // The list renders again when its answer arrives; the retrying assertions read the badge that
    // stays.
    await expect(page.getByText(/^Example G1 ·/)).toBeVisible();
    const badge = page
      .getByRole('table', { name: 'Production orders' })
      .locator('[data-tone="neutral"]')
      .filter({ hasText: 'Planned' })
      .first();
    await expect(badge).toHaveText('Planned');
    await expect(badge).toHaveCSS('background-color', await paint(page, 'var(--muted)'));
    await expect(badge).toHaveCSS('color', await paint(page, 'var(--muted-foreground)'));

    // Calendar B3 has three shifts; each block and its legend key take the shift's edge and fill.
    await page.goto(
      `${coreLinks.settings.calendars.calendar({ plant, calendarId: 'B3' }).href}?week=2026-11-09`,
    );
    const legend = page.getByRole('list', { name: 'Legend' });
    const week = page.getByRole('img', { name: /^Week 46:/ });
    await expect(week).toBeVisible();
    for (const color of [1, 2, 3]) {
      const edge = await paint(page, `var(--shift-${color})`);
      const fill = await paint(page, `var(--shift-${color}-subtle)`);
      for (const element of [
        legend.locator(`[data-shift-color="${color}"]`),
        week.locator(`[data-shift-color="${color}"]`).first(),
      ]) {
        await expect(element, `shift ${color}`).toHaveCSS('border-top-color', edge);
        await expect(element, `shift ${color}`).toHaveCSS('background-color', fill);
      }
    }
  });
});
