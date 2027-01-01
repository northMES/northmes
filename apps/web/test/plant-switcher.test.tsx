// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineWebModule, useShell } from '@northmes/web-sdk';
import { createMemoryHistory, createRoute, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ShellModule, shellModules } from '../src/modules.ts';
import { createShellRouter } from '../src/shell/index.ts';
import { PageFrame } from '../src/ui/components/page-frame/index.ts';
import { fakeSession } from './auth/fake-session.ts';
import { expectLogo } from './product-logo.ts';
import { mockLegacyDirectory, modulesFor } from './settings-fixtures.tsx';

afterEach(cleanup);

/** A plant as coreCompanies lists it. */
interface PlantNode {
  readonly slug: string;
  readonly name: string;
}

/** A company as coreCompanies lists it, with fictional plants. */
function company(name: string, plants: readonly PlantNode[]) {
  return {
    __typename: 'Company',
    id: `company-${name}`,
    dataLanguage: null,
    name,
    plants: plants.map(({ slug, name: plantName }) => ({
      __typename: 'Plant',
      id: `plant-${name}-${slug}`,
      slug,
      name: plantName,
    })),
  };
}

const plantA = { slug: 'plant-a', name: 'Plant A' };
const plantB = { slug: 'plant-b', name: 'Plant B' };
const plantC = { slug: 'plant-c', name: 'Plant C' };

/** Plants A and B of one company, and plant C of another. */
const twoCompanies = [company('Demo Works', [plantA, plantB]), company('Nordic Tools', [plantC])];

/** A list screen whose h1 takes focus. */
function OrdersScreen() {
  const { plant } = useShell();
  return <PageFrame title={`Production orders of ${plant}`}>{null}</PageFrame>;
}

/** A detail screen under the orders list. */
function OrderScreen() {
  return <PageFrame title="Order 1001">{null}</PageFrame>;
}

const planning: ShellModule = {
  label: 'Planning',
  order: 20,
  links: [
    {
      label: 'Production orders',
      icon: 'ClipboardList',
      link: ({ plant }) => ({ href: `/${plant}/planning/orders` }),
    },
  ],
  module: defineWebModule({
    id: 'planning',
    version: '0.4.0',
    routes: (plantRoute) => {
      const planningRoute = createRoute({ getParentRoute: () => plantRoute, path: 'planning' });
      const ordersRoute = createRoute({ getParentRoute: () => planningRoute, path: 'orders' });
      const listRoute = createRoute({
        getParentRoute: () => ordersRoute,
        path: '/',
        component: OrdersScreen,
      });
      const orderRoute = createRoute({
        getParentRoute: () => ordersRoute,
        path: '$orderId',
        component: OrderScreen,
      });
      return planningRoute.addChildren([ordersRoute.addChildren([listRoute, orderRoute])]);
    },
  }),
};

/**
 * A fetch that answers coreCompanies with these companies and leaves every other request
 * unanswered, and records the operation name and x-northmes-plant of each request.
 */
function apiWith(companies: readonly ReturnType<typeof company>[]) {
  const requests: { operation: string; plant: string | null }[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    if (String(_url).includes('/web/modules?')) {
      const address = new URL(String(_url), location.origin).searchParams.get('plant');
      return modulesFor(
        companies.flatMap((c) =>
          c.plants.filter((p) => address === ('slug' in c ? `${c.slug}/${p.slug}` : p.slug)),
        )[0],
      );
    }
    const { operationName } = JSON.parse(String(init?.body)) as { operationName: string };
    requests.push({
      operation: operationName,
      plant: new Headers(init?.headers).get('x-northmes-plant'),
    });
    if (operationName !== 'CoreCompanies') return new Promise<Response>(() => {});
    return new Response(JSON.stringify({ data: { coreCompanies: companies } }), {
      headers: { 'content-type': 'application/graphql-response+json' },
    });
  });
  return { fetch, requests };
}

/** Renders the shell at path for a signed-in viewer whose plants are those of companies. */
function renderAt(
  path: string,
  companies: readonly (ReturnType<typeof company> & { slug?: string })[],
  modules: readonly ShellModule[] = [planning],
) {
  const api = apiWith(companies);
  const companyScoped = companies.some((company) => 'slug' in company);
  if (!companyScoped) mockLegacyDirectory();
  const router = createShellRouter(modules, {
    companyScoped,
    session: fakeSession(),
    fetch: api.fetch,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return { ...api, router };
}

/** The sidebar's nav, Main. */
function sidebar(): Promise<HTMLElement> {
  return screen.findByRole('navigation', { name: 'Main' });
}

/** Opens the switcher with the keyboard and returns its menu. */
async function openSwitcher(user: ReturnType<typeof userEvent.setup>, name: RegExp | string) {
  const switcher = await within(await sidebar()).findByRole('button', { name });
  switcher.focus();
  await user.keyboard('{Enter}');
  // The menu takes its name from the switcher that opens it.
  return { switcher, menu: await screen.findByRole('menu', { name: /switch plant$/ }) };
}

/** The text and href of each plant link in a menu group. */
function plantLinks(group: HTMLElement) {
  return within(group)
    .getAllByRole('menuitem')
    .map((item) => [item.textContent, item.getAttribute('href')]);
}

describe('the plant switcher', () => {
  it('E04-S04 switches between companies with the same plant slug and preserves list search', async () => {
    const user = userEvent.setup();
    const { router } = renderAt('/acme/plant-a/planning/orders?q=test', [
      { ...company('Demo Works', [{ ...plantA, name: 'Demo A' }]), slug: 'demo' },
      { ...company('Acme', [plantA]), slug: 'acme' },
    ]);
    const { menu } = await openSwitcher(user, 'Acme, Plant A, switch plant');
    const [other, current] = within(menu).getAllByRole('menuitem');
    expect(current?.getAttribute('aria-current')).toBe('page');
    expect(other?.getAttribute('href')).toBe('/demo/plant-a/planning/orders?q=test');
    if (!other) throw new Error('Missing plant link');
    await user.click(other);
    await screen.findByRole('heading', { name: 'Production orders of demo/plant-a' });
    expect(router.state.location.href).toBe('/demo/plant-a/planning/orders?q=test');
  });

  it('E04-S04 the switcher is the first item of the sidebar, named by its company and plant', async () => {
    const user = userEvent.setup();
    renderAt('/plant-a/planning/orders', twoCompanies);
    await screen.findByRole('heading', { level: 1, name: 'Production orders of plant-a' });
    await within(await sidebar()).findByRole('button', { name: /switch plant$/ });
    (document.activeElement as HTMLElement | null)?.blur();

    await user.tab();
    await user.tab();

    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Demo Works, Plant A, switch plant',
    );
    expect(document.activeElement?.getAttribute('aria-haspopup')).toBe('menu');
  });

  it('E04-S04 plants of two companies render under two group labels, and the link to the current plant carries aria-current', async () => {
    const user = userEvent.setup();
    renderAt('/plant-a/planning/orders', twoCompanies);

    const { menu } = await openSwitcher(user, 'Demo Works, Plant A, switch plant');

    const groups = within(menu).getAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-labelledby'))).not.toContain(null);
    expect(
      groups.map(
        (group) =>
          document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent,
      ),
    ).toEqual(['Demo Works', 'Nordic Tools']);
    expect(groups.map(plantLinks)).toEqual([
      [
        ['Plant A', '/plant-a/planning/orders'],
        ['Plant B', '/plant-b/planning/orders'],
      ],
      [['Plant C', '/plant-c/planning/orders']],
    ]);
    const current = within(menu).getByRole('menuitem', { name: 'Plant A' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(
      within(menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it('E04-S04 plants of one company render without group labels', async () => {
    const user = userEvent.setup();
    renderAt('/plant-b/planning/orders', [company('Demo Works', [plantA, plantB])]);

    const { menu } = await openSwitcher(user, 'Demo Works, Plant B, switch plant');

    expect(within(menu).queryAllByRole('group')).toEqual([]);
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Plant A', 'Plant B']);
  });

  it('E04-S04 plants of one company render without group labels, also when another company of the user has no plant yet', async () => {
    const user = userEvent.setup();
    renderAt('/plant-b/planning/orders', [
      company('Demo Works', [plantA, plantB]),
      company('Nordic Tools', []),
    ]);

    const { menu } = await openSwitcher(user, 'Demo Works, Plant B, switch plant');

    expect(within(menu).queryAllByRole('group')).toEqual([]);
    expect(menu.textContent).not.toContain('Nordic Tools');
  });

  it("E04-S04 the company mark shows the company's initial letter, hidden from assistive technology (PL26)", async () => {
    renderAt('/plant-a/planning/orders', twoCompanies);

    const switcher = await within(await sidebar()).findByRole('button', { name: /switch plant$/ });

    const mark = switcher.querySelector('[aria-hidden="true"]');
    expect(mark?.textContent).toBe('D');
    expect(mark?.querySelector('svg')).toBeNull();
  });

  it('E04-S04 with one plant the switcher is not rendered, and the sidebar head names the company and the plant as text', async () => {
    renderAt('/plant-a/planning/orders', [company('Demo Works', [plantA])]);
    const nav = await sidebar();

    await within(nav).findByText('Plant A');

    expect(within(nav).queryByRole('button', { name: /switch plant$/ })).toBeNull();
    expect(within(nav).getByText('Demo Works')).toBeDefined();
  });

  it('E04-S04 on /plant-a/planning/orders/1001 the plant-b link is /plant-b/planning/orders, and on a page whose only param is the plant the link keeps the page and its search', async () => {
    const user = userEvent.setup();
    renderAt('/plant-a/planning/orders/1001', twoCompanies);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    const detail = await openSwitcher(user, /switch plant$/);
    expect(
      within(detail.menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('href'),
    ).toBe('/plant-b/planning/orders');
    await user.keyboard('{Escape}');
    cleanup();

    renderAt('/plant-a/planning/orders?page=2', twoCompanies);
    const list = await openSwitcher(user, /switch plant$/);
    expect(within(list.menu).getByRole('menuitem', { name: 'Plant C' }).getAttribute('href')).toBe(
      '/plant-c/planning/orders?page=2',
    );
  });

  it('E04-S04 resets the article cursor but keeps live search when switching plants', async () => {
    renderAt('/plant-a/articles?source=plant&q=bolt&page=2&after=abc', twoCompanies, shellModules);
    const { menu } = await openSwitcher(userEvent.setup(), /switch plant$/);
    const href = within(menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('href');
    const url = new URL(href ?? '', 'https://example.test');
    expect(url.pathname).toBe('/plant-b/articles');
    expect(Object.fromEntries(url.searchParams)).toEqual({ source: 'plant', q: 'bolt' });
  });

  it('E04-S04 keeps only the plant source when leaving an order for another plant', async () => {
    renderAt('/plant-a/planning/orders/1001?source=plant&tab=jobs&q=1001', twoCompanies);
    const { menu } = await openSwitcher(userEvent.setup(), /switch plant$/);
    expect(within(menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('href')).toBe(
      '/plant-b/planning/orders?source=plant',
    );
  });

  it('E04-S04 clears a plant-specific move from a shared board URL without an explicit source', async () => {
    renderAt(
      '/plant-a/planning/board?move=019a0000-0000-7000-8000-000000000001&from=2030-01-01',
      twoCompanies,
      shellModules,
    );
    const { menu } = await openSwitcher(userEvent.setup(), /switch plant$/);
    expect(within(menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('href')).toBe(
      '/plant-b/planning/board?from=2030-01-01',
    );
  });

  it('E04-S04 drops the selected order and its chain but keeps the live timeline range across plants', async () => {
    renderAt(
      '/plant-a/planning/board?source=plant&order=1001&chain=1&from=2030-01-01',
      twoCompanies,
      shellModules,
    );
    const { menu } = await openSwitcher(userEvent.setup(), /switch plant$/);
    expect(within(menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('href')).toBe(
      '/plant-b/planning/board?source=plant&from=2030-01-01',
    );
  });

  it('ADR0092 on Users with Place set to the plant, the link to Plant B keeps place=plant', async () => {
    const user = userEvent.setup();
    renderAt('/plant-a/settings/users?place=plant', twoCompanies, shellModules);

    const { menu } = await openSwitcher(user, /switch plant$/);

    expect(within(menu).getByRole('menuitem', { name: 'Plant B' }).getAttribute('href')).toBe(
      '/plant-b/settings/users?place=plant',
    );
  });

  it('E04-S04 Enter opens the switcher on the first plant other than the current one, Escape returns focus to it, and a plant opens the same page there with focus on its h1', async () => {
    const user = userEvent.setup();
    const { router, requests } = renderAt('/plant-a/planning/orders', twoCompanies);

    const { switcher, menu } = await openSwitcher(user, /switch plant$/);
    await waitFor(() =>
      expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Plant B' })),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(switcher));

    await user.keyboard('{Enter}');
    await screen.findByRole('menu', { name: /switch plant$/ });
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Plant B'));
    await user.keyboard('{End}{Enter}');

    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Production orders of plant-c',
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(router.state.location.pathname).toBe('/plant-c/planning/orders');
    expect(requests.filter(({ operation }) => operation === 'CoreCompanies')).toEqual([
      { operation: 'CoreCompanies', plant: null },
    ]);
  });
});

describe('the plant crumb', () => {
  /** The breadcrumb's items and links in the top bar. */
  function breadcrumb() {
    const nav = within(screen.getByRole('banner')).getByRole('navigation', { name: 'Breadcrumb' });
    return {
      items: within(nav)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      links: within(nav)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    };
  }

  it("E04-S04 the breadcrumb starts with the plant's name, linked to the plant's first page, and the title names the plant", async () => {
    renderAt('/plant-b/planning/orders/1001', [company('Demo Works', [plantA, plantB])]);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    await waitFor(() => expect(breadcrumb().items[0]).toBe('Plant B'));
    expect(breadcrumb().links[0]).toEqual(['Plant B', '/plant-b/planning/orders']);
    expect(document.title).toBe('Order 1001 · Plant B · NorthMES');
  });

  it('E04-S04 with plants in two companies a company crumb without a link comes first', async () => {
    renderAt('/plant-c/planning/orders/1001', twoCompanies);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    await waitFor(() =>
      expect(breadcrumb().items.slice(0, 2)).toEqual(['Nordic Tools', 'Plant C']),
    );
    expect(breadcrumb().links.map(([label]) => label)).not.toContain('Nordic Tools');
  });
});

describe('a plant the user cannot open', () => {
  it("E04-S04 a plant slug that is none of the user's plants shows Page not found with the user's plants by company, without the sidebar (D2 ST29)", async () => {
    renderAt('/plant-x/planning/orders', twoCompanies);

    // The shell shows the slug while the plants load, then the page of an unknown plant.
    await screen.findByRole('heading', { level: 1, name: 'Page not found' });
    const main = screen.getByRole('main');
    expect(document.title).toBe('Page not found · NorthMES');
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(main.textContent).toContain(
      'There is no plant at /plant-x/planning/orders that you can open. The link may be out of date.',
    );
    expect(within(main).getByRole('heading', { level: 2, name: 'Your plants' })).toBeDefined();
    const lists = within(main).getAllByRole('list');
    expect(lists.map((list) => list.getAttribute('aria-labelledby'))).toHaveLength(2);
    expect(
      lists.map((list) => document.getElementById(list.getAttribute('aria-labelledby') ?? '')),
    ).toEqual(within(main).getAllByRole('heading', { level: 3 }));
    expect(
      within(main)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Demo Works', 'Nordic Tools']);
    expect(
      within(main)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Plant A', '/plant-a/planning/orders'],
      ['Plant B', '/plant-b/planning/orders'],
      ['Plant C', '/plant-c/planning/orders'],
    ]);
    expect(main.textContent).toContain('/plant-c');
  });

  it('E04-S04 the unknown plant page has a top bar with the NorthMES mark and the account menu, so the user can sign out (D2 ST29)', async () => {
    const user = userEvent.setup();
    const { router } = renderAt('/plant-x/planning/orders', twoCompanies);
    await screen.findByRole('heading', { level: 1, name: 'Page not found' });

    const banner = screen.getByRole('banner');
    expectLogo(banner);
    await user.click(within(banner).getByRole('button', { name: 'Alex Lund, alex.lund, account' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));

    await screen.findByRole('heading', { level: 1, name: 'Sign in to NorthMES' });
    expect(router.state.location.pathname).toBe('/sign-in');
  });
});
