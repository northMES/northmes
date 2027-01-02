// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { unitOf } from '@northmes/contracts';
import { coreLinks } from '@northmes/core-contracts';
import type { Locator, Page } from '@playwright/test';
import { landingPath } from '../apps/web/src/ui/lib/landing-link.ts';
import { test as base, expect, freshSignInClient, plant, uniqueCode } from './fixtures.ts';
import { addPressOperation } from './planning/plant-order.ts';

type Check = (state: string) => Promise<void>;

function plantPages(page: Page, checkA11y: Check) {
  const open = async (name: string) => {
    await page.getByRole('link', { name, exact: true }).click();
    if (name === 'Settings') {
      await expect(page.locator('#sidebar-group-planning')).toHaveCSS('opacity', '0');
    }
  };
  const main = page.getByRole('main');
  const release = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Release orders' });
  const checkPage = async (state: string) => {
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.getByText(/^Could not load|^Something went wrong/)).toHaveCount(0);
    await checkA11y(`First plant ${state}`);
  };
  const empty = async (name: string, message: string) => {
    await test.step(name, async () => {
      await open(name);
      await expect(main.getByText(message, { exact: true })).toBeVisible();
      await checkPage(name);
    });
  };
  return { main, open, empty, checkPage, release };
}

async function createPlant(page: Page, name: string, slug = 'plant-a') {
  await page.getByLabel('Plant name').fill(name);
  await page.getByLabel('Slug', { exact: true }).fill(slug);
  await page.getByLabel('Time zone', { exact: true }).selectOption('Europe/Stockholm');
  await page.getByLabel('Production day start').fill('06:00');
  await page.getByRole('button', { name: 'Create plant' }).click();
}

const test = base.extend<{
  newCompany: (
    prefix: string,
    audit?: Check,
  ) => Promise<{ first: Locator; signInAgain: () => Promise<void> }>;
  startPlant: (
    prefix: string,
  ) => Promise<ReturnType<typeof plantPages> & { signInAgain: () => Promise<void> }>;
}>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) =>
      errors.push(`${error.name} at ${new URL(page.url()).pathname}`),
    );
    await use(page);
    expect(errors).toEqual([]);
  },
  newCompany: async ({ page, stack, signIn }, use) => {
    await use(async (prefix, audit) => {
      const admin = stack.createFirstAdmin?.(prefix);
      if (!admin) throw new Error('Expected the new company admin');
      await freshSignInClient(page);
      await page.goto(landingPath);
      await expect(page.getByLabel('Email')).toBeVisible();
      await audit?.('First admin sign in');
      await page.getByLabel('Email').fill(admin.email);
      await page.getByLabel('Password', { exact: true }).fill(admin.temporaryPassword);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
      await audit?.('First admin password change');
      const password = randomUUID();
      await page.getByLabel('New password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Save and continue' }).click();
      const first = page.getByRole('link', { name: `Create first plant for ${prefix} Works` });
      await expect(first).toBeVisible();
      await expect(first).toHaveAttribute('href', `/settings/${admin.companyId}/core/plants`);
      await audit?.('First plant link');
      const signInAgain = async () => {
        const href = page.url();
        await page.getByRole('button', { name: /, account$/ }).click();
        await page.getByRole('menuitem', { name: 'Sign out' }).click();
        await expect(page.getByLabel('Email')).toBeVisible();
        await signIn(href, { email: admin.email, password });
      };
      return { first, signInAgain };
    });
  },
  startPlant: async ({ page, newCompany, checkA11y }, use) => {
    await use(async (prefix) => {
      return test.step(`Create the first plant for ${prefix} Works`, async () => {
        const { first, signInAgain } = await newCompany(prefix);
        await first.click();
        await expect(page.getByText('No plants yet.')).toBeVisible();
        await createPlant(page, 'West Works');
        await page.getByRole('link', { name: 'West Works', exact: true }).click();
        await expect(page.getByText('No dashboard tabs yet')).toBeVisible();
        return { ...plantPages(page, checkA11y), signInAgain };
      });
    });
  },
});

// Each company gets a fresh admin. Neither password belongs in a browser trace.
test.use({ firstPlant: true, trace: 'off', actionTimeout: 10000, timezoneId: 'UTC' });

test('E05-S15 the first stock order appears in Production orders and Release orders after reload', async ({
  page,
  startPlant,
}) => {
  const { main, open, empty, checkPage, release, signInAgain } = await startPlant('OrderEntry');
  await empty('Production orders', 'No production orders yet');
  await open('New production order');
  await expect(
    main.getByText('Assign an article to this plant and add a routing operation first.'),
  ).toBeVisible();
  await expect(main.getByRole('button', { name: 'Create order' })).toBeDisabled();
  await checkPage('order entry without routings');
  await page.getByRole('button', { name: 'Master data' }).click();
  await open('Articles');
  await open('New article');
  await page.getByLabel('Article number').fill('BR-100');
  await page.getByLabel('Name', { exact: true }).fill('Mounting plate');
  await page.getByLabel('Stock unit').selectOption({ label: unitOf('PIECE').label });
  await page.getByRole('button', { name: 'Save article' }).click();
  await addPressOperation(page);
  await checkPage('first stock article with a routing');
  await open('Production orders');
  await open('New production order');
  await page
    .getByLabel('Article', { exact: true })
    .selectOption({ label: 'BR-100, Mounting plate' });
  await page.getByLabel('Quantity', { exact: true }).fill('120');
  await page.getByLabel('Deadline date', { exact: true }).fill('2030-01-02');
  // A short identifier still needs a 24 px wide target on the dashboard.
  await page.getByLabel(/^Order number/).fill('A1');
  await checkPage('first valid stock order');
  await page.getByRole('button', { name: 'Create order' }).click();
  await main.getByRole('link', { name: 'Open order A1' }).click();
  await expect(main.getByRole('heading', { name: 'Order A1' })).toBeVisible();
  await checkPage('first saved order');
  await page.reload();
  await expect(main.getByText('Mounting plate', { exact: true })).toBeVisible();
  await open('Production orders');
  await expect(main.getByRole('link', { name: 'A1' })).toBeVisible();
  await checkPage('first production order in list');
  await release.click();
  await expect(main.getByRole('button', { name: 'Release order A1' })).toBeVisible();
  await checkPage('first production order ready for release');
  await main.getByRole('button', { name: 'Release order A1' }).click();
  await expect(main.getByRole('row').filter({ hasText: 'A1' })).toContainText('Released');
  await checkPage('first released production order');
  await open('Job orders');
  const job = main.getByRole('row').filter({ hasText: 'A1.10' });
  await expect(job).toContainText('Not placed');
  await signInAgain();
  await expect(job).toContainText('Mounting plate');
  await checkPage('first saved job before machine setup');
  await open('Dashboard');
  const saved = main.getByRole('link', { name: 'A1', exact: true });
  await expect(saved).toBeVisible();
  const target = await saved.boundingBox();
  expect(target?.height).toBeGreaterThanOrEqual(24);
  expect(target?.width).toBeGreaterThanOrEqual(24);
  await expect(main.getByRole('listitem').filter({ hasText: 'A1' })).toContainText(
    'Mounting plate',
  );
  await checkPage('first released order on the dashboard');
  await saved.click();
  await expect(main.getByRole('heading', { name: 'Order A1' })).toBeVisible();
  await checkPage('saved order opened from the dashboard');
});

test('E07-S02 first admin creates customer demand and recovers saved supply after signing out', async ({
  page,
  newCompany,
  checkA11y,
}) => {
  test.setTimeout(150000);
  const { first, signInAgain } = await newCompany('Demand', checkA11y);
  await first.click();
  await createPlant(page, 'West Works');
  await page.getByRole('link', { name: 'West Works', exact: true }).click();
  await expect(page.getByText('No dashboard tabs yet')).toBeVisible();
  const link = (name: string) => page.getByRole('link', { name, exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const input = (name: string) => page.getByLabel(name, { exact: true });
  await link('Customer orders').click();
  await expect(page.getByText('No customer orders yet')).toBeVisible();
  await checkA11y('New company without customer orders');
  await link('New customer order').click();
  await expect(link('New customer')).toBeVisible();
  await expect(link('New article')).toBeVisible();
  await checkA11y('Missing customer and article');
  const entry = page.url();
  await link('New customer').click();
  await input('Customer number').fill('C-1');
  await input('Name').fill('Valve works');
  await button('Save customer').click();
  await expect(page.getByRole('heading', { name: 'Valve works' })).toBeVisible();
  await page.goto(entry);
  await link('New article').click();
  await input('Article number').fill('PL-1');
  await input('Name').fill('Mounting plate');
  await input('Stock unit').selectOption({ label: unitOf('PIECE').label });
  await button('Save article').click();
  await addPressOperation(page);
  await link('Release orders').click();
  await button('New stock order').click();
  await input('Article').selectOption({ label: 'PL-1, Mounting plate' });
  await input('Quantity').fill('120');
  await input('Deadline date').fill('2030-04-04');
  await page
    .getByRole('dialog')
    .getByLabel(/^Order number/)
    .fill('P-120');
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await checkA11y('First supplying order');
  await button('Create order').click();
  await expect(page.getByRole('row').filter({ hasText: 'P-120' })).toBeVisible();
  await page.goto(entry);
  await input('Article').selectOption({ label: 'Mounting plate (PL-1), pcs' });
  await input('Customer').selectOption({ label: 'Valve works (C-1)' });
  await input('Order number').fill('CO-100');
  await input('Quantity').fill('100.000001');
  await input('Wanted date').fill('2030-04-05');
  await checkA11y('First customer order ready');
  await button('Create customer order').click();
  await expect(button('Edit line')).toBeVisible();
  await checkA11y('Saved company line');
  await button('Edit order').click();
  await page.getByLabel(/^Customer reference/).fill('REF-100');
  await checkA11y('Edit customer order header');
  await button('Save order').click();
  await expect(page.getByText('Reference: REF-100')).toBeVisible();
  await button('Edit line').click();
  await input('Quantity').fill('104.000001');
  await checkA11y('Edit company line');
  await button('Save line').click();
  await expect(page.getByText(/104[.,]000001 pcs/)).toBeVisible();
  await button('Change delivering plant').click();
  await input('Delivering plant').selectOption({ label: 'West Works' });
  await checkA11y('Assign delivering plant');
  await button('Save plant').click();
  await expect(page.getByText('Delivering plant: West Works')).toBeVisible();
  await button('Allocate supply').click();
  await input('Production order').selectOption({ label: 'P-120, 120 pcs' });
  await input('Allocation quantity').fill('89.000001');
  await checkA11y('Allocate saved production order');
  await button('Save allocation').click();
  await expect(link('P-120')).toBeVisible();
  await checkA11y('Allocated customer order');
  await button('Allocate supply').click();
  await input('Production order').selectOption({ label: 'P-120, 120 pcs' });
  await expect(input('Allocation quantity')).toHaveValue('89,000001');
  await input('Allocation quantity').fill('104.000002');
  await button('Save allocation').click();
  await expect(page.getByText(/exceeds the available production/)).toBeVisible();
  await checkA11y('Allocation exceeds demand');
  await input('Allocation quantity').fill('100.000001');
  await button('Save allocation').click();
  await expect(page.getByText(/100[.,]000001 pcs/)).toHaveCount(2);
  await signInAgain();
  await expect(link('P-120')).toBeVisible();
  await page.reload();
  await expect(link('P-120')).toBeVisible();
  await expect(page.getByText(/100[.,]000001 pcs/)).toHaveCount(2);
  await expect(page.getByText('Reference: REF-100')).toBeVisible();
  await link('P-120').click();
  await expect(link('CO-100, line 10')).toBeVisible();
  await expect(page.getByText('Valve works (C-1)', { exact: true })).toBeVisible();
  await checkA11y('Production order with saved customer supply');
  await link('CO-100, line 10').click();
  await expect(link('P-120')).toBeVisible();
  await checkA11y('Customer order opened from production supply');
  await link('Valve works (C-1)').click();
  await expect(link('CO-100')).toBeVisible();
  await checkA11y('Customer with a saved order in history');
  await link('CO-100').click();
  await expect(link('P-120')).toBeVisible();
  await checkA11y('Customer order opened from customer history');
  await link('Valve works (C-1)').click();
  await link('View customer orders').click();
  await expect(button('Clear customer filter')).toBeVisible();
  await expect(link('CO-100')).toBeVisible();
  await checkA11y('Customer order register');
  await button('Order lines').click();
  await expect(link('CO-100 / 10')).toBeVisible();
  await checkA11y('Customer order lines');
  await link('CO-100 / 10').click();
  await button('Unlink P-120').click();
  await checkA11y('Confirm unlink');
  await button('Confirm unlink').click();
  await expect(page.getByText('No supply linked at this plant.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('No supply linked at this plant.')).toBeVisible();
  await expect(link('P-120')).toHaveCount(0);
  await checkA11y('Customer order after unlink');
});

test('E05-S15 First admin creates a plant, rejects a duplicate slug and recovers the dashboard', async ({
  page,
  newCompany,
  checkA11y,
}) => {
  const { first } = await newCompany('First', checkA11y);
  const { main, checkPage } = plantPages(page, checkA11y);
  const gate = Promise.withResolvers<void>();
  let failDashboard = true;
  await page.route('**/graphql', async (route) => {
    if (route.request().postData()?.includes('CorePlantTimeZones')) await gate.promise;
    if (failDashboard && route.request().postData()?.includes('CoreDashboardTabs')) {
      await route.fulfill({ status: 503 });
      return;
    }
    await route.continue();
  });
  await first.click();
  await expect(page.getByText('Loading plants…')).toBeVisible();
  await checkA11y('Loading plants', { busy: true });
  gate.resolve();
  await expect(page.getByText('No plants yet.')).toBeVisible();
  await expect(page).toHaveTitle('Plants · First Works · NorthMES');
  await checkA11y('First plant form');
  await page.reload();
  await expect(page.getByText('No plants yet.')).toBeVisible();
  await expect(page).toHaveTitle('Plants · First Works · NorthMES');
  await createPlant(page, 'West Works');
  // Demo Works already uses plant-a. First Works can use it independently.
  const link = page
    .getByRole('listitem')
    .filter({ hasText: '/first-works/plant-a' })
    .getByRole('link', { name: 'West Works', exact: true });
  await expect(link).toHaveAttribute('href', '/first-works/plant-a');
  await checkA11y('Created first plant');
  await createPlant(page, 'East Works');
  await expect(page.getByLabel('Slug', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await checkA11y('Duplicate slug within First Works');
  await page.reload();
  await link.click();
  const settings = page.getByRole('link', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await expect(main.getByText('Could not load the dashboard')).toBeVisible();
  await checkA11y('First plant dashboard unavailable');
  failDashboard = false;
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByText('No dashboard tabs yet')).toBeVisible();
  await checkPage('dashboard');
  await settings.click();
  const plants = page.getByRole('link', { name: 'Plants', exact: true });
  await expect(plants).toHaveAttribute(
    'href',
    coreLinks.settings.plants({ plant: 'first-works/plant-a' }).href,
  );
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await checkA11y('First plant settings');
  await plants.click();
  await expect(link).toBeVisible();
  await page.reload();
  await expect(link).toBeVisible();
  await expect(page).toHaveTitle('Plants · West Works · NorthMES');
  await expect(page.getByRole('navigation', { name: 'West Works settings' })).toBeVisible();
  await checkA11y('Plants deep link');
});

test('ADR0078 saves a plant widget without assigning a source to inherited demo widgets', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(coreLinks.settings.plants({ plant }).href);
  const name = uniqueCode('Widgets');
  await createPlant(page, name, name.toLowerCase());
  const main = page.getByRole('main');
  await main.getByRole('link', { name, exact: true }).click();
  await expect(main.getByRole('region', { name: 'Late orders' })).toContainText(
    'This example widget has no plant data source.',
  );
  await checkA11y('Inherited example layout at a new plant');
  await page.getByRole('button', { name: 'Edit layout' }).click();
  await page.getByRole('button', { name: 'Add widget' }).click();
  const catalog = page.getByRole('dialog', { name: 'Add widget' });
  await expect(catalog.getByRole('button', { name: 'Add Active articles' })).toBeVisible();
  await expect
    .poll(() => catalog.evaluate((element) => element.getAnimations({ subtree: true }).length))
    .toBe(0);
  await checkA11y('Plant widget catalog');
  await catalog.getByRole('button', { name: 'Add Production orders' }).click();
  const orders = main.getByRole('region', { name: 'Production orders' });
  await expect(orders).toContainText('No production orders yet.');
  await checkA11y('Plant widget in edit mode');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Edit layout' })).toBeVisible();
  await page.reload();
  await expect(orders).toContainText('No production orders yet.');
  await checkA11y('Saved plant widget');
  const regularPlant = page.url();
  await page.goto(coreLinks.dashboard({ plant }).href);
  await expect(orders.getByText(/^Showing .* orders$/)).toBeVisible();
  await expect(orders.getByText('Demo')).toHaveCount(0);
  await expect(main.getByRole('region', { name: 'Late orders' }).getByText('Demo')).toBeVisible();
  await checkA11y('A plant widget on the example plant shared tab');
  await page.goto(regularPlant);
  await expect(orders).toContainText('No production orders yet.');
  await page.getByRole('button', { name: 'Edit layout' }).click();
  await page.getByRole('button', { name: 'Widget actions, Production orders' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Edit layout' })).toBeVisible();
});

test('ADR0078 the dashboard counts a new plant article after reload', async ({
  page,
  startPlant,
  checkA11y,
}) => {
  const { main, open, checkPage } = await startPlant('Dashboard');
  const articles = main.getByRole('region', { name: 'Active articles' });
  await expect(articles.getByText('0')).toBeVisible();
  await expect(main.getByText('No active machines.')).toHaveCount(2);
  await expect(main.getByText('No production orders yet.')).toBeVisible();
  await checkPage('empty dashboard widgets');
  await page.getByRole('button', { name: 'Master data' }).click();
  await open('Articles');
  await page.getByRole('link', { name: 'New article' }).click();
  await page.getByLabel('Article number').fill(uniqueCode('DB'));
  await page.getByLabel('Name', { exact: true }).fill('Base plate');
  await page.getByLabel('Stock unit').selectOption({ label: unitOf('PIECE').label });
  await checkA11y('Dashboard article form');
  await page.getByRole('button', { name: 'Save article' }).click();
  await expect(main.getByRole('heading', { level: 1, name: /Base plate/ })).toBeVisible();
  await checkPage('dashboard article');
  await open('Dashboard');
  await expect(articles.getByText('1')).toBeVisible();
  await page.reload();
  await expect(articles.getByText('1')).toBeVisible();
  await checkPage('dashboard with an article');
  await main.getByRole('button', { name: 'Create personal tab' }).click();
  const mine = main.getByRole('tab', { name: 'My dashboard', selected: true });
  await expect(mine).toBeVisible();
  await expect(page).toHaveURL(/\?tab=/);
  const selected = page.url();
  await expect(main.getByText('My dashboard has no widgets yet.')).toBeVisible();
  await checkPage('empty personal tab');
  await page.getByRole('button', { name: 'Edit layout' }).click();
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('button', { name: 'Add Active articles' }).click();
  await expect(articles.getByText('1')).toBeVisible();
  await checkPage('editing a personal tab');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Edit layout' })).toBeVisible();
  const gate = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    if (route.request().postData()?.includes('DashboardArticles')) await gate.promise;
    await route.continue();
  });
  try {
    await page.reload();
    await expect(articles.getByText('Loading widget…')).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status')).toHaveText('Active articles: Loading widget…');
    await checkA11y('Loading a saved plant widget', { busy: true });
  } finally {
    gate.resolve();
  }
  await expect(page).toHaveURL(selected);
  await expect(mine).toBeVisible();
  await expect(articles.getByText('1')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Create personal tab' })).toHaveCount(0);
  await checkPage('saved personal tab');
});

test('E05-S15 Master data opens with all five registers empty', async ({ page, startPlant }) => {
  const { checkPage, empty } = await startPlant('Master');
  await page.getByRole('button', { name: 'Master data' }).click();
  await checkPage('Master data expanded');
  await empty('Articles', 'No articles yet');
  await empty('Article groups', 'No article groups yet');
  await empty('Routings', 'No routings yet');
  await empty('Tools', 'No tools yet');
  await empty('Customers', 'No customers yet');
});

test('E05-S15 Planning sidebar opens only live views for a new plant', async ({ startPlant }) => {
  const { open, main, empty, checkPage } = await startPlant('Sidebar');
  await empty('Customer orders', 'No customer orders yet');
  await empty('Stock', 'No warehouses at this plant');
  await empty('Production orders', 'No production orders yet');
  await empty('Job orders', 'No open job orders');
  for (const name of ['Order Gantt', 'Planning board']) {
    await open(name);
    await expect(main.getByRole('heading', { name: 'Confirm plant working hours' })).toBeVisible();
    await expect(main.getByText(/06:00 in Europe\/Stockholm/)).toBeVisible();
    await checkPage(`${name} defaults to the new plant`);
  }
});

test('E06-S07 first admin sets up Stock, counts zero and reloads a recount', async ({
  page,
  startPlant,
  checkA11y,
}) => {
  test.slow();
  const { main, open, checkPage } = await startPlant('Inventory');
  const gate = Promise.withResolvers<void>();
  await page.route('**/graphql', async (route) => {
    if (route.request().postData()?.includes('StockWarehouses')) await gate.promise;
    await route.continue();
  });
  await open('Stock');
  await expect(main.getByText('Loading warehouses…')).toBeVisible();
  await checkA11y('Stock loading', { busy: true });
  gate.resolve();
  await main.getByRole('link', { name: 'Manage warehouses' }).click();
  await page.getByRole('button', { name: 'New warehouse' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill('A');
  await dialog.getByLabel('Name', { exact: true }).fill('Stores');
  await dialog.getByLabel('Plant', { exact: true }).selectOption({ label: 'West Works' });
  await dialog.getByRole('button', { name: 'Save warehouse' }).click();
  await expect(page.getByRole('row', { name: /Stores/ })).toBeVisible();
  await expect(page.locator('#sidebar-group-planning')).toHaveCSS('opacity', '0');
  await checkPage('warehouse ready');
  await page.goBack();
  await expect(main.getByText('No articles at this plant')).toBeVisible();
  await expect(page.locator('#sidebar-group-planning')).toHaveCSS('opacity', '1');
  await checkPage('empty Stock');
  await main.getByRole('link', { name: 'New article' }).click();
  await page.getByLabel('Article number').fill('A-100');
  await page.getByLabel('Name', { exact: true }).fill('Axle');
  await page.getByLabel('Stock unit').selectOption({ label: unitOf('PIECE').label });
  await page.getByRole('button', { name: 'Save article' }).click();
  await expect(main.getByRole('heading', { name: 'Axle' })).toBeVisible();
  await open('Stock');
  const row = main.getByRole('row', { name: /A-100/ });
  await expect(row).toContainText('Unknown');
  await checkPage('uncounted article');
  const search = main.getByRole('searchbox', { name: 'Search articles' });
  await search.fill('miss');
  await expect(main.getByText('No matching articles')).toBeVisible();
  await expect(search).toBeFocused();
  await page.keyboard.type('ing');
  await expect(page).toHaveURL(/[?&]q=missing(?:&|$)/);
  await expect(search).toHaveValue('missing');
  await expect(main.getByText('No matching articles')).toBeVisible();
  await checkPage('empty stock search');
  await main.getByRole('button', { name: 'Show all articles' }).click();
  await row.getByRole('link').click();
  await expect(main.getByText('No counts yet')).toBeVisible();
  await expect(main.getByText('No projected requirements')).toBeVisible();
  await checkPage('empty count history and requirements');
  for (const [quantity, reason] of [
    ['0', 'First count'],
    ['1234,000001', 'Recount'],
  ] as const) {
    await main.getByRole('button', { name: 'Record count' }).click();
    await dialog.getByLabel('Quantity', { exact: true }).fill(quantity);
    await dialog.getByLabel('Reason', { exact: true }).fill(reason);
    await expect(dialog).toHaveCSS('opacity', '1');
    if (quantity === '0') {
      await dialog.getByLabel('Quantity', { exact: true }).fill('-1');
      await dialog.getByRole('button', { name: 'Save count' }).click();
      const refusal = 'Enter zero or a positive quantity.';
      await expect(dialog.getByText(refusal)).toBeVisible();
      await expect(page.locator('#announcer-assertive')).toHaveText(refusal);
      await checkA11y('Refused negative count');
      await dialog.getByLabel('Quantity', { exact: true }).fill(quantity);
    }
    await checkA11y(`Stock entry ${reason}`);
    await dialog.getByRole('button', { name: 'Save count' }).click();
    await expect(main.getByText(reason, { exact: true })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Record count' })).toBeFocused();
    await checkPage(reason);
    await page.reload();
    await expect(main.getByText(reason, { exact: true })).toBeVisible();
  }
  await expect(main.getByRole('row', { name: /First count/ })).toContainText('0 pcs');
  await expect(main.getByRole('row', { name: /Recount/ })).toContainText('1 234,000001 pcs');
  await main.getByRole('link', { name: 'Back to Stock' }).click();
  await expect(row).toContainText('1 234,000001 pcs');
  await checkPage('reloaded stock');
});

test('E05-S15 Planning shows missing prerequisites before the first calendar', async ({
  page,
  startPlant,
  checkA11y,
}) => {
  const { open, main, release, empty, checkPage } = await startPlant('Planning');
  // Release orders links to the plant's own jobs and timelines.
  await empty('Release orders', 'No production orders yet');
  await page.getByRole('button', { name: 'New stock order' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByText('Assign an article to this plant and add a routing operation first.'),
  ).toBeVisible();
  await expect(dialog).toHaveCSS('opacity', '1');
  await checkA11y('First plant stock order without articles');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await empty('Plant job orders', 'No open job orders');
  await page.getByRole('tab', { name: 'Workload' }).click();
  await expect(main.getByText('No plant calendar', { exact: true })).toBeVisible();
  await checkPage('workload');
  for (const timeline of ['Plant order Gantt', 'Plant planning board']) {
    await release.click();
    await open(timeline);
    await expect(main.getByRole('heading', { name: 'Confirm plant working hours' })).toBeVisible();
    await expect(
      main.getByText(/production day starts at 06:00 in Europe\/Stockholm/),
    ).toBeVisible();
    await checkPage(`${timeline} before calendar setup`);
  }
});

test('E05-S15 A calendar preview requires a deliberate switch to live working hours', async ({
  page,
  startPlant,
}) => {
  const { main, checkPage } = await startPlant('Preview');
  const url = coreLinks.settings.calendars({ plant: 'preview-works/plant-a' }).href;
  await page.goto(`${url}?preview=empty`);
  const live = main.getByRole('link', { name: 'Open live data' });
  await expect(live).toHaveAttribute('href', url);
  const create = main.getByRole('button', { name: 'New calendar' });
  await expect(create).toHaveCount(0);
  await checkPage('blocked calendar preview');
  await live.press('Enter');
  await expect(create).toBeVisible();
  await checkPage('live calendar after leaving preview');
});

test('E05-S15 Plant settings open without machines or equipment groups', async ({ startPlant }) => {
  const { open, main, empty, checkPage } = await startPlant('Equipment');
  await open('Settings');
  await empty('Machines', 'No machines yet');
  await main.getByRole('link', { name: 'New machine', exact: true }).first().click();
  await expect(main.getByRole('heading', { name: 'No active equipment groups' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'New equipment group' })).toBeVisible();
  await checkPage('first machine needs an equipment group');
  await empty('Equipment groups', 'No equipment groups yet');
  await open('Plant formats');
  await expect(main.getByRole('combobox', { name: 'Date format' })).toBeVisible();
  await checkPage('plant formats');
  await open('Planning rules');
  await expect(main.getByRole('region', { name: 'Frozen window' })).toBeVisible();
  await checkPage('planning rules');
  await open('Board fields');
  await expect(main.getByRole('region', { name: 'Hover fields' })).toBeVisible();
  await checkPage('board fields');
});

test('E05-S15 Company settings show the first admin without custom roles or warehouses', async ({
  startPlant,
}) => {
  const { open, main, empty, checkPage } = await startPlant('Company');
  await open('Settings');
  await open('General');
  await expect(main.getByRole('combobox', { name: 'Data language' })).toBeVisible();
  await checkPage('general');
  await open('Users');
  await expect(main.getByRole('row').filter({ hasText: 'company.admin' })).toBeVisible();
  await checkPage('users');
  await empty('Roles', 'No custom roles yet');
  await empty('Warehouses', 'No warehouses yet');
  await open('Company formats');
  await expect(main.getByRole('combobox', { name: 'Date format' })).toBeVisible();
  await checkPage('company formats');
});

test('E05-S15 The first calendar in Settings opens planning without machines or orders', async ({
  page,
  startPlant,
  checkA11y,
}) => {
  const { open, main, release, empty, checkPage } = await startPlant('Calendar');
  await open('Settings');
  await open('Plant');
  await expect(main.getByRole('heading', { name: 'West Works' })).toBeVisible();
  await expect(main.getByText('Europe/Stockholm')).toBeVisible();
  await checkPage('saved plant overview');
  const hours = page.getByRole('link', { name: 'Plant working hours' });
  await hours.click();
  await expect(main.getByRole('heading', { name: 'Plant working hours' })).toBeVisible();
  await checkA11y('First plant calendars');
  await empty('Plant exceptions', 'No plant calendar yet');
  await hours.click();
  await expect(main.getByRole('heading', { name: 'Plant working hours' })).toBeVisible();
  await open('Calendars');
  await expect(main.getByRole('heading', { name: 'No plant calendar yet' })).toBeVisible();
  await hours.click();
  await expect(page.getByText(/production day starts at 06:00 in Europe\/Stockholm/)).toBeVisible();
  await checkA11y('First plant clock before shifts');
  await page.getByRole('button', { name: 'New calendar' }).click();
  await page.getByLabel('Calendar name').fill('West shifts');
  await expect(page.getByLabel('Time zone', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Production day start')).toHaveCount(0);
  await page.getByLabel('Effective from').fill('2020-01-06');
  const shift = page.getByRole('group', { name: 'Shift 1', exact: true });
  await shift.getByLabel('Start', { exact: true }).fill('07:00');
  await shift.getByLabel('End', { exact: true }).fill('15:00');
  await checkA11y('First shift with saved plant clock');
  await page.getByRole('button', { name: 'Save working hours' }).click();
  await expect(page.getByRole('region', { name: 'From 2020-01-06' })).toContainText('07:00');
  await expect(
    page.getByText(/Europe\/Stockholm. The production day starts at 06:00/),
  ).toBeVisible();
  await checkA11y('First calendar with saved plant clock');

  // The calendar opens the timelines, still without machines or orders.
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await release.click();
  await empty('Plant order Gantt', 'No open orders');
  await release.click();
  await empty('Plant planning board', 'No machines to plan at this plant yet');
  await release.click();
  await open('Plant job orders');
  await expect(main.getByText('No open job orders')).toBeVisible();
  await checkPage('job orders after calendar setup');
  await page.getByRole('tab', { name: 'Workload' }).click();
  await expect(main.getByText('No plannable machines')).toBeVisible();
  await checkPage('workload after calendar setup');
});

test('E05-S15 Planning saves Monday in Stockholm while the UTC browser is still on Sunday', async ({
  page,
  signIn,
  checkA11y,
}) => {
  // Playwright controls Date, but Chromium's native Temporal reads the system clock.
  // Use the app's Temporal polyfill so both read the same fixed instant.
  await page.addInitScript(() => Reflect.deleteProperty(globalThis, 'Temporal'));
  await signIn(coreLinks.settings.plants({ plant }).href);
  const name = uniqueCode('West');
  await page.getByLabel('Plant name').fill(name);
  await page.getByLabel('Slug', { exact: true }).fill(name.toLowerCase());
  await page.getByLabel('Time zone', { exact: true }).selectOption('Europe/Stockholm');
  await page.getByLabel('Production day start').fill('05:30');
  await checkA11y('New plant with an early production day');
  await page.getByRole('button', { name: 'Create plant' }).click();
  const created = page.getByRole('main').getByRole('link', { name, exact: true });
  await expect(created).toBeVisible();
  await checkA11y('Created plant for planning');
  await created.click();
  await expect(page.getByRole('tab', { name: 'Company overview' })).toBeVisible();
  await checkA11y('Planning plant dashboard');
  await page.getByRole('link', { name: 'Release orders' }).click();
  await expect(page.getByText('No production orders yet')).toBeVisible();
  await checkA11y('Planning plant without orders');
  // Sunday 23:30 UTC is already Monday 00:30 in Stockholm.
  await page.clock.setFixedTime(new Date('2027-01-03T23:30:00Z'));
  await page.getByRole('link', { name: 'Plant order Gantt' }).click();
  const save = page.getByRole('button', { name: 'Save plant calendar' });
  await expect(page.getByText(/production day starts at 05:30 in Europe\/Stockholm/)).toBeVisible();
  await expect(page.getByLabel('First Monday')).toHaveValue('2027-01-04');
  await checkA11y('Planning first calendar with an early production day');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/graphql') &&
      response.request().postDataJSON()?.operationName === 'FirstCalendar',
  );
  await save.click();
  const result = await saved;
  expect(result.request().postDataJSON().variables.input.effectiveFrom).toBe('2027-01-04');
  expect(await result.json()).not.toHaveProperty('errors');
  await expect(page.getByText('No open orders')).toBeVisible();
  await checkA11y('Planning first calendar saved');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  // Settings collapses the main sidebar. Check contrast after its labels finish fading.
  await expect(page.locator('#sidebar-group-planning')).toHaveCSS('opacity', '0');
  await page.getByRole('link', { name: 'Calendars', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved exceptions' })).toBeVisible();
  await checkA11y('Plant exceptions after saving the first planning calendar');
  await page.getByRole('link', { name: 'Plant working hours' }).click();
  await expect(page.getByRole('heading', { name: 'Plant working hours' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'From 2027-01-04' })).toBeVisible();
  await expect(
    page.getByText(/Europe\/Stockholm. The production day starts at 05:30/),
  ).toBeVisible();
  await checkA11y('Planning calendar clock in Settings');
});
