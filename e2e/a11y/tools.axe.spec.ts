// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { seedCompany } from '../../scripts/stack/seed.mjs';
import { routeOperation } from '../equipment.ts';
import { expect, plant, test } from '../fixtures.ts';

test.describe('the tools pages', () => {
  test('#729 ADR0021 each state of the tools pages passes the WCAG 2.2 AA rules', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    const tools = coreLinks.tools({ plant }).href;
    const list = await routeOperation(page, 'CoreTools', 'coreTools');
    const one = await routeOperation(page, 'CoreTool');
    await signIn(coreLinks.tools.new({ plant }).href);
    await expect(page.getByRole('radiogroup', { name: 'Scope' })).toBeVisible();
    await checkA11y('the new tool form');

    await page.getByRole('radio', { name: new RegExp(`^${seedCompany.name}`) }).click();
    await page.getByLabel('Code').fill('T-312');
    await page.getByLabel('Name', { exact: true }).fill('Shared die');
    await page.getByRole('button', { name: 'Save tool' }).click();
    await expect(
      page.getByText(`Every plant of ${seedCompany.name} can use this tool.`),
    ).toBeVisible();
    await checkA11y('a shared tool');
    await page.goto(coreLinks.tools.new({ plant }).href);
    await page.getByLabel('Code').fill('T-311');
    await page.getByLabel('Name', { exact: true }).fill('Mould');
    await page.getByRole('button', { name: 'Save tool' }).click();
    await expect(page.getByText('Only Plant A can use this tool.')).toBeVisible();
    const detail = page.url();
    await checkA11y('a tool');

    await page.goto(tools);
    await expect(page.getByRole('table', { name: 'Tools of Plant A' })).toBeVisible();
    await checkA11y('the tools list');
    await page.goto(coreLinks.tools({ plant }, { source: 'erp', unused: '1' }).href);
    await expect(page.getByText(/Filters not applied: Source, Not used only/)).toBeVisible();
    await checkA11y('a tool list with preview filters');
    await page.getByRole('button', { name: 'Remove unavailable filters' }).click();
    await expect(page.getByRole('searchbox', { name: 'Search tools' })).toBeFocused();
    await page.locator('button[aria-haspopup="menu"]', { hasText: /^Scope/ }).click();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await checkA11y('the Scope menu open');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    await page.goto(coreLinks.tools.tool({ plant, toolId: 'T-311' }).href);
    await expect(page).toHaveURL(detail);
    await page.getByRole('link', { name: 'Edit tool' }).click();
    await page.getByLabel('Code', { exact: true }).fill('T-313');
    await page.getByLabel('Name', { exact: true }).fill('New mould');
    await checkA11y('the edit form');
    const edit = page.url();
    await page.getByRole('button', { name: 'Save tool' }).click();
    await expect(page.getByText('New mould').first()).toBeVisible();
    await expect(page).toHaveURL(detail);
    await expect(page.getByRole('heading', { level: 1, name: 'Tool T-313' })).toBeVisible();
    await page.goto(detail);
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    // The dialog fades in; axe reads its text against the page until it has (#867).
    await expect(page.getByRole('alertdialog')).toHaveCSS('opacity', '1');
    await expect(page.getByText('New mould').first()).toBeVisible();
    await checkA11y('the archive dialog');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(tools);
    await expect(page.getByRole('region', { name: 'Tools, scrolls sideways' })).toBeVisible();
    await checkA11y('the tools list at 320 px');
    await page.goto(detail);
    await expect(page.getByText('Only Plant A can use this tool.')).toBeVisible();
    await checkA11y('the tool at 320 px');
    await page.goto(edit);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('New mould');
    await checkA11y('the edit form at 320 px');
    await page.setViewportSize({ width: 1440, height: 900 });

    list('hold');
    await page.goto(tools);
    await expect(page.getByRole('table', { name: 'Tools' })).toHaveAttribute('aria-busy', 'true');
    await checkA11y('the tools list loading', { busy: true });

    list('empty');
    await page.goto(tools);
    await expect(page.getByRole('heading', { level: 2, name: 'No tools yet' })).toBeVisible();
    await checkA11y('the tools list empty');

    list('fail');
    await page.goto(tools);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Could not load tools' }),
    ).toBeVisible();
    await checkA11y('the tools list failed');

    list('forbidden');
    await page.goto(tools);
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'You need the permission to read tools in Plant A',
      }),
    ).toBeVisible();
    await checkA11y('the tools list without access');
    list('pass');

    one('hold');
    await page.goto(edit);
    await expect(page.getByText('Loading the tool.')).toBeVisible();
    await checkA11y('the edit form loading', { busy: true });

    await page.goto(detail);
    await expect(page.getByRole('heading', { level: 1, name: 'Tool' })).toBeVisible();
    // The page frame marks the loading tool busy; it draws no skeleton, so the busy element is
    // empty and never visible.
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(1);
    await checkA11y('a tool loading', { busy: true });

    one('fail');
    await page.goto(detail);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Could not load the tool' }),
    ).toBeVisible();
    await checkA11y('a tool failed');

    one('forbidden');
    await page.goto(detail);
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'You need the permission to read tools in Plant A',
      }),
    ).toBeVisible();
    await checkA11y('a tool without access');
    one('pass');

    await page.goto(
      coreLinks.tools.tool({
        plant,
        toolId: '019a0000-0000-7000-8000-0000000000ff',
      }).href,
    );
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'This tool does not exist or you cannot see it',
      }),
    ).toBeVisible();
    await checkA11y('a tool that does not exist');

    await page.goto(detail);
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Archive tool' }).click();
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
    // Restore appears while the confirmation dialog is still fading out.
    await expect(page.getByRole('alertdialog', { includeHidden: true })).toHaveCount(0);
    await checkA11y('an archived tool');
    await page.goto(tools);
    await expect(page.getByRole('link', { name: 'T-312', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'T-313', exact: true })).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Show archived' }).check();
    await expect(page.getByText('Archived', { exact: true })).toBeVisible();
    await checkA11y('tools with archives');
    await page.getByRole('link', { name: 'T-313', exact: true }).click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toHaveCSS('opacity', '1');
    await checkA11y('the restore dialog');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restore tool' }).click();
    await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
    await page.goto(tools);
    await expect(page.getByRole('link', { name: 'T-313', exact: true })).toBeVisible();
  });
});
