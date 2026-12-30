// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { devAdmin } from '../../scripts/stack/seed.mjs';
import { routeOperation } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';

test.describe('the customer pages', () => {
  test('#69 ADR0021 manage a company customer through the live register', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    const customers = coreLinks.customers({ plant }).href;
    const code = uniqueCode('CU');
    const list = await routeOperation(page, 'CoreCustomers', 'coreCustomers');
    const one = await routeOperation(page, 'CoreCustomer');
    list('hold');
    await signIn(customers);
    await expect(page.getByRole('table', { name: 'Customers' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await checkA11y('the customers list loading', { busy: true });
    list('empty');
    await page.goto(customers);
    await expect(page.getByRole('heading', { name: 'No customers yet' })).toBeVisible();
    await checkA11y('the customers list empty');
    list('fail');
    await page.goto(customers);
    await expect(page.getByRole('heading', { name: 'Could not load customers' })).toBeVisible();
    await checkA11y('the customers list failed');
    list('pass');
    await page.getByRole('link', { name: 'New customer' }).click();
    await page.getByLabel('Customer number').fill(code);
    await page.getByLabel('Name', { exact: true }).fill('Valve works');
    await checkA11y('new customer');
    const save = page.getByRole('button', { name: 'Save customer' });
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Valve works' })).toBeVisible();
    await checkA11y('a customer');
    const detail = page.url();
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill('Pump works');
    await checkA11y('edit customer');
    const edit = page.url();
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Pump works' })).toBeVisible();
    await page.goto(customers);
    await expect(page.getByRole('link', { name: code })).toHaveAttribute(
      'href',
      new URL(detail).pathname,
    );
    await checkA11y('the customers list');
    await page.goto(coreLinks.customers.customer({ plant, customerId: code }).href);
    await expect(page.getByRole('heading', { level: 1, name: 'Pump works' })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 900 });
    await checkA11y('a customer at 320 px');
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const action of ['Archive', 'Restore']) {
      await page.getByRole('button', { name: action, exact: true }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toHaveCSS('opacity', '1');
      await checkA11y(`${action} customer dialog`);
      await dialog.getByRole('button', { name: `${action} customer` }).click();
      await expect(dialog).toHaveCount(0);
      if (action === 'Archive') {
        await expect(page.getByText('Archived', { exact: true })).toBeVisible();
        await checkA11y('archived customer');
        await page.goto(customers);
        await page.getByRole('checkbox', { name: 'Show archived' }).click();
        await expect(page.getByText('Archived', { exact: true })).toBeVisible();
        await checkA11y('customers with archived rows');
        await page.getByRole('link', { name: code }).click();
      }
    }
    await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
    one('hold');
    for (const [url, label] of [
      [detail, 'a customer'],
      [edit, 'edit customer'],
    ] as const) {
      await page.goto(url);
      await expect(page.locator('main [aria-busy="true"]')).toHaveCount(1);
      await checkA11y(`${label} loading`, { busy: true });
    }
    one('pass');
    await page.goto(coreLinks.customers.customer({ plant, customerId: 'K-9999' }).href);
    await expect(
      page.getByRole('heading', { name: 'This customer does not exist or you cannot see it' }),
    ).toBeVisible();
    await checkA11y('a customer that does not exist');
  });

  test('#69 validation and an archive during editing keep the customer entries accessible', async ({
    page,
    signIn,
    browser,
    baseURL,
    checkA11y,
  }, testInfo) => {
    const code = uniqueCode('EDIT');
    const reloadMode = await routeOperation(page, 'CoreCustomer');
    await signIn(coreLinks.customers.new({ plant }).href);
    const save = page.getByRole('button', { name: 'Save customer' });
    const number = page.getByLabel('Customer number');
    const name = page.getByLabel('Name', { exact: true });
    await save.click();
    await expect(page.getByRole('group', { name: 'Could not save the customer' })).toBeFocused();
    await expect(number).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await checkA11y('customer validation errors');
    await number.fill(code);
    await name.fill('Original name');
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Original name' })).toBeVisible();
    const detail = page.url();
    await page.getByRole('link', { name: 'Edit', exact: true }).click();
    await name.fill('Unsaved name');
    await number.fill(`${code}X`);
    const admin = await browser.newContext({
      baseURL,
      extraHTTPHeaders: {
        'x-forwarded-for': `10.202.${testInfo.repeatEachIndex % 256}.${testInfo.retry + 1}`,
      },
    });
    try {
      const other = await admin.newPage();
      await other.goto(detail);
      await other.getByLabel('Email').fill(devAdmin.email);
      await other.getByLabel('Password', { exact: true }).fill(devAdmin.password);
      await other.getByRole('button', { name: 'Sign in' }).click();
      await other.getByRole('button', { name: 'Archive', exact: true }).click();
      await other.getByRole('button', { name: 'Archive customer' }).click();
      await expect(other.getByText('Archived', { exact: true })).toBeVisible();
      await save.click();
      await expect(
        page.getByRole('group', { name: 'This customer changed while you edited it' }),
      ).toBeFocused();
      await checkA11y('customer edit conflict');
      const reload = page.getByRole('button', { name: 'Reload customer' });
      reloadMode('fail');
      await reload.click();
      const form = page.locator('form').filter({ has: save });
      await expect(form.getByText(/Could not reload the customer/)).toBeVisible();
      await expect(name).toHaveValue('Unsaved name');
      await expect(number).toHaveValue(`${code}X`);
      await checkA11y('customer conflict after failed reload');
      reloadMode('pass');
      await reload.click();
      await expect(form.getByText(/This customer is archived/)).toBeVisible();
      await expect(name).toHaveValue('Unsaved name');
      await expect(number).toHaveValue(`${code}X`);
      await checkA11y('customer archived during edit');
      await other.getByRole('button', { name: 'Restore', exact: true }).click();
      await other.getByRole('button', { name: 'Restore customer' }).click();
      await expect(other.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
      await reload.click();
      await expect(number).toBeFocused();
      await expect(name).toHaveValue('Unsaved name');
      await expect(number).toHaveValue(`${code}X`);
      await checkA11y('customer draft after restore');
      await save.click();
      await expect(page.getByRole('heading', { level: 1, name: 'Unsaved name' })).toBeVisible();
      await expect(page).toHaveURL(detail);
    } finally {
      await admin.close();
    }
  });

  test("#728 ADR0021 a customer order's page and its supply step pass the WCAG 2.2 AA rules", async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(
      planningLinks.customerOrders.customerOrder({ plant, customerOrderId: '40211' }).href,
    );
    await expect(
      page.getByRole('heading', { level: 1, name: 'Customer order 40211' }),
    ).toBeVisible();
    await checkA11y('a customer order');

    await page.getByRole('button', { name: 'Supply from an order, line 2' }).click();
    const dialog = page.getByRole('dialog', { name: 'Supply line 2 from a production order' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    await checkA11y('the supply step of line 2');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);

    await page.goto(
      planningLinks.customerOrders.customerOrder({ plant, customerOrderId: '99999' }).href,
    );
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'This customer order does not exist or you cannot see it',
      }),
    ).toBeVisible();
    await checkA11y('a customer order that does not exist');
  });
});
