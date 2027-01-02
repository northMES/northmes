// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { routeOperation } from '../equipment.ts';
import { expect, plant, test } from '../fixtures.ts';

// The axe check of ADR 0021 over the states of the inventory pages (design #729): the warehouses
// among the company's settings with their loading, empty, failed and no-access states; the Stock
// page with a filter menu open, at 320 px and in its loading, empty, failed and no-access states;
// and the stock of one article with its chart and movements, and not found. The Stock pages read the
// fixture G1, so every state is the same in every run; the preview key opens the states on mock
// data.

/** An href with a search. */
function withSearch(href: string, search: Record<string, string>): string {
  return `${href}?${new URLSearchParams(search).toString()}`;
}

test.describe('the inventory pages', () => {
  test('E06-S07 ADR0021 manage company warehouses and check each state for WCAG 2.2 AA', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    const warehouses = coreLinks.settings.warehouses({ plant }).href;
    const list = await routeOperation(page, 'CoreWarehouses', 'coreWarehouses');
    list('hold');
    await signIn(warehouses);
    await expect(page.getByRole('table', { name: 'Warehouses' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await checkA11y('the warehouses loading', { busy: true });

    list('pass');
    await expect(page.getByRole('heading', { level: 2, name: 'No warehouses yet' })).toBeVisible();
    await checkA11y('the warehouses empty');

    await page.getByRole('button', { name: 'New warehouse' }).click();
    const form = page.getByRole('dialog');
    await expect(form).toHaveCSS('opacity', '1');
    await checkA11y('the new warehouse form');
    await form.getByLabel('Code').fill('WH-1');
    await form.getByLabel('Name', { exact: true }).fill('Receiving');
    await form.getByLabel('Plant', { exact: true }).selectOption({ label: 'Plant A' });
    await form.getByRole('button', { name: 'Save warehouse' }).click();
    await expect(page.getByRole('row', { name: /WH-1.*Receiving.*Plant A/ })).toBeVisible();
    await checkA11y('the warehouses');
    await page.getByRole('button', { name: 'Edit, WH-1' }).click();
    await expect(form).toHaveCSS('opacity', '1');
    await form.getByLabel('Plant', { exact: true }).selectOption({ label: 'Plant B' });
    await checkA11y('the changed warehouse mapping');
    await form.getByRole('button', { name: 'Save warehouse' }).click();
    await expect(page.getByRole('row', { name: /WH-1.*Receiving.*Plant B/ })).toBeVisible();
    await checkA11y('the saved mapping');
    await page
      .getByRole('combobox', { name: 'Filter by plant' })
      .selectOption({ label: 'Plant A' });
    await expect(
      page.getByRole('heading', { name: 'No warehouses match these filters' }),
    ).toBeVisible();
    await checkA11y('no warehouses mapped to the selected plant');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.getByRole('button', { name: 'Archive, WH-1' }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toHaveCSS('opacity', '1');
    await checkA11y('archive warehouse');
    await confirmation.getByRole('button', { name: 'Archive warehouse' }).click();
    await expect(page.getByRole('heading', { name: 'No warehouses yet' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Show archived' }).click();
    const restore = page.getByRole('button', { name: 'Restore, WH-1' });
    await expect(restore).toBeVisible();
    await checkA11y('archived warehouses');
    await restore.click();
    await expect(confirmation).toHaveCSS('opacity', '1');
    await checkA11y('restore warehouse');
    await confirmation.getByRole('button', { name: 'Restore warehouse' }).click();
    await expect(page.getByRole('button', { name: 'Edit, WH-1' })).toBeVisible();
    await checkA11y('restored warehouse');

    await page.getByRole('button', { name: 'New warehouse' }).click();
    const code = form.getByLabel('Code');
    const name = form.getByLabel('Name', { exact: true });
    const mapping = form.getByLabel('Plant', { exact: true });
    const save = form.getByRole('button', { name: 'Save warehouse' });
    const summary = form.getByRole('group', { name: 'Could not save the warehouse' });
    await code.fill('wh-1');
    await name.fill('Packing');
    await mapping.selectOption({ label: 'Plant A' });
    await save.click();
    await expect(summary).toBeFocused();
    await expect(code).toHaveValue('wh-1');
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveValue('Packing');
    await expect(mapping.locator('option:checked')).toHaveText('Plant A');
    await checkA11y('duplicate company warehouse code');
    await summary.getByRole('link', { name: /Code wh-1 is already in use/ }).click();
    await expect(code).toBeFocused();
    await code.fill('WH-2');
    await save.click();
    await expect(page.getByRole('row', { name: /WH-2.*Packing.*Plant A/ })).toBeVisible();
    await checkA11y('corrected warehouse code');

    // Let another edit commit first. Both writes use the real API and the same initial version.
    let compete = true;
    await page.route('**/graphql', async (route) => {
      const request = route.request();
      if (compete && request.method() === 'POST') {
        const body = request.postDataJSON();
        if (body.operationName === 'CoreUpdateWarehouse') {
          compete = false;
          body.variables.input.name = 'Dispatch';
          const other = await route.fetch({ postData: body });
          expect(await other.json()).toMatchObject({
            data: { coreUpdateWarehouse: { version: 2 } },
          });
        }
      }
      await route.fallback();
    });
    const edit = page.getByRole('button', { name: 'Edit, WH-2' });
    await edit.click();
    await name.fill('Shipping');
    await save.click();
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('Cancel and reopen');
    await expect(name).toHaveValue('Shipping');
    await checkA11y('stale warehouse edit');
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('row', { name: /WH-2.*Dispatch.*Plant A/ })).toBeVisible();
    await checkA11y('warehouse refreshed after conflict');
    await edit.click();
    await expect(form).toHaveCSS('opacity', '1');
    await expect(name).toHaveValue('Dispatch');
    await checkA11y('warehouse reopened at the current version');
    await name.fill('Shipping');
    await save.click();
    await expect(page.getByRole('row', { name: /WH-2.*Shipping.*Plant A/ })).toBeVisible();
    await checkA11y('warehouse saved after conflict');
    list('fail');
    await page.goto(warehouses);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Could not load warehouses' }),
    ).toBeVisible();
    await checkA11y('the warehouses failed');

    list('forbidden');
    await page.goto(warehouses);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'No access to Warehouses',
      }),
    ).toBeVisible();
    await checkA11y('the warehouses without access');
  });

  test('#729 ADR0021 each state of the Stock page passes the WCAG 2.2 AA rules', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    const stock = planningLinks.stock({ plant }).href;
    await signIn(withSearch(stock, { preview: 'g1' }));
    await expect(page.getByRole('table', { name: 'Stock of Plant A by article' })).toBeVisible();
    await expect(page.getByRole('note')).toBeVisible();
    await checkA11y('the Stock page');

    await page.locator('button[aria-haspopup="menu"]', { hasText: /^Warehouse$/ }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: /^A-RM/ })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await checkA11y('the Warehouse filter menu open');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(withSearch(stock, { preview: 'g1' }));
    await expect(page.getByRole('list', { name: 'Stock of Plant A by article' })).toBeVisible();
    await checkA11y('the Stock page at 320 px');
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(withSearch(stock, { preview: 'loading' }));
    await expect(
      page.getByRole('table', { name: 'Stock of the plant by article' }),
    ).toHaveAttribute('aria-busy', 'true');
    await checkA11y('the Stock page loading', { busy: true });

    await page.goto(withSearch(stock, { preview: 'empty' }));
    await expect(
      page.getByRole('heading', { level: 2, name: 'No stock from the ERP yet' }),
    ).toBeVisible();
    await checkA11y('the Stock page with no stock');

    await page.goto(withSearch(stock, { preview: 'error' }));
    await expect(
      page.getByRole('heading', { level: 2, name: 'Could not load the stock' }),
    ).toBeVisible();
    await checkA11y('the Stock page failed');

    await page.goto(withSearch(stock, { preview: 'forbidden' }));
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'You need the permission to read stock at this plant',
      }),
    ).toBeVisible();
    await checkA11y('the Stock page without access');
  });

  test('#729 ADR0021 the stock of an article passes the WCAG 2.2 AA rules', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(
      withSearch(planningLinks.stock.article({ plant, articleId: '30-2011' }).href, {
        preview: 'g1',
      }),
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Round bar 36 C45' })).toBeVisible();
    await expect(page.getByRole('figure', { name: /^Falls below zero/ })).toBeVisible();
    await checkA11y('the stock of a material short for a job order');

    await page.goto(
      withSearch(planningLinks.stock.article({ plant, articleId: '20-1001' }).href, {
        preview: 'g1',
      }),
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Bracket L' })).toBeVisible();
    await checkA11y('the stock of a finished article');

    await page.goto(
      withSearch(planningLinks.stock.article({ plant, articleId: '99-0000' }).href, {
        preview: 'g1',
      }),
    );
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'This article has no stock at this plant or does not exist',
      }),
    ).toBeVisible();
    await checkA11y('an article without stock');
  });
});
