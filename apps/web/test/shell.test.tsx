// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql, type TypedDocumentNode } from '@apollo/client';
import { useApolloClient, useQuery } from '@apollo/client/react';
import { defineSettings } from '@northmes/contracts';
import { SettingsForm } from '@northmes/ui';
import { defineWebModule, usePlantTime, useShell } from '@northmes/web-sdk';
import { createRoute, useNavigate } from '@tanstack/react-router';
import {
  act,
  cleanup,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useContext, useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useBoardRefresh } from '../src/modules/planning/use-board-refresh.ts';
import { type ShellModule, shellModules } from '../src/modules.ts';
import { CoreCompanies } from '../src/shell/companies.graphql.ts';
import { usePlantFormats } from '../src/shell/use-plant-formats.ts';
import { ConfirmDialog } from '../src/ui/components/confirm-dialog/index.ts';
import { PageFrame } from '../src/ui/components/page-frame/index.ts';
import type { NavIconName } from '../src/ui/lib/nav-icon-names.ts';
import { connectionProbe, ReconnectContext } from '../src/ui/lib/reconnect.ts';
import { Button } from '../src/ui/primitives/button.tsx';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../src/ui/primitives/dialog.tsx';
import {
  companies,
  demoCompanies,
  fakeApi,
  focusedName,
  linksIn,
  modulesFor,
  renderShellAt,
  settingsModule,
  setViewport,
  viewer,
} from './settings-fixtures.tsx';

afterEach(() => {
  cleanup();
  setViewport(1440, 900);
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
});

/** A screen whose h1 cannot take focus. */
function BoardScreen() {
  const { plant } = useShell();
  return <h1>Board of {plant}</h1>;
}

/** A list screen in a page frame, with a page action and a control in its content. */
function OrdersScreen() {
  return (
    <PageFrame title="Production orders" actions={<Button>New order</Button>}>
      <button type="button">Search orders</button>
    </PageFrame>
  );
}

/** A detail screen in a page frame, under its list's crumb. */
function OrderScreen() {
  const { plant } = useShell();
  return (
    <PageFrame
      title="Order 1001"
      crumbs={[{ label: 'Production orders', href: `/${plant}/planning/orders` }]}
    >
      <p>Order 1001</p>
    </PageFrame>
  );
}

const planning: ShellModule = {
  label: 'Planning',
  order: 20,
  links: [
    {
      label: 'Planning board',
      icon: 'ChartGantt',
      link: ({ plant }) => ({ href: `/${plant}/planning/board` }),
    },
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
      const boardRoute = createRoute({
        getParentRoute: () => planningRoute,
        path: 'board',
        component: BoardScreen,
      });
      const ordersRoute = createRoute({ getParentRoute: () => planningRoute, path: 'orders' });
      const orderListRoute = createRoute({
        getParentRoute: () => ordersRoute,
        path: '/',
        component: OrdersScreen,
      });
      const orderRoute = createRoute({
        getParentRoute: () => ordersRoute,
        path: '$orderId',
        component: OrderScreen,
      });
      return planningRoute.addChildren([
        boardRoute,
        ordersRoute.addChildren([orderListRoute, orderRoute]),
      ]);
    },
  }),
};

/** A screen with an h1 that can take focus and a button that changes only the search. */
function SettingsScreen() {
  const navigate = useNavigate();
  return (
    <>
      <h1 tabIndex={-1}>Settings</h1>
      <button type="button" onClick={() => navigate({ to: '.', search: { tab: 'history' } })}>
        Show history
      </button>
    </>
  );
}

const settings: ShellModule = {
  label: 'Settings',
  order: 40,
  links: [
    {
      label: 'Settings',
      icon: 'CalendarCog',
      link: ({ plant }) => ({ href: `/${plant}/calendar` }),
    },
  ],
  module: defineWebModule({
    id: 'calendar',
    version: '0.4.0',
    routes: (plantRoute) =>
      createRoute({
        getParentRoute: () => plantRoute,
        path: 'calendar',
        component: SettingsScreen,
      }),
  }),
};

const pingQuery: TypedDocumentNode<{ ping: string }> = gql`
  query Ping {
    ping
  }
`;

const save = vi.fn(async (_input: { changes: string }) => 2);
const opened = vi.fn((_client: ReturnType<typeof useApolloClient>) => {});
const rules = defineSettings({
  factor: z.number().meta({ label: 'Factor', description: 'Planning factor.' }),
});

function PingScreen() {
  const reconnect = useContext(ReconnectContext);
  const client = useApolloClient();
  useEffect(() => {
    opened(client);
    // Board polling runs outside the page's click and form handlers.
    const poll = () => {
      void client
        .query({
          query: pingQuery,
          fetchPolicy: 'no-cache',
          context: { fetchOptions: connectionProbe },
        })
        .then(() => reconnect?.());
    };
    window.addEventListener('test-board-poll', poll);
    return () => window.removeEventListener('test-board-poll', poll);
  }, [client, reconnect]);
  const { data, error } = useQuery(pingQuery);
  const time = usePlantTime();
  const { plant } = useShell();
  if (error) return <p>{error.message}</p>;
  return (
    <>
      <p>{data ? `The API answered ${data.ping}` : 'Loading'}</p>
      <p>{time.formatDateTime('2026-10-25T23:05:00Z')}</p>
      <input aria-label="Draft" />
      <SettingsForm
        definition={rules}
        settingsKey="quality.rules"
        scope="plant"
        scopeKey={plant}
        command={{ fields: z.object({ changes: z.string() }) }}
        companyVersion={1}
        version={1}
        defaults={{ factor: 1 }}
        plant={{}}
        company={{}}
        save={save}
      />
    </>
  );
}

const inspections = ({ plant }: { plant: string }) => ({ href: `/${plant}/quality` });

const quality: ShellModule = {
  label: 'Quality',
  order: 10,
  links: [
    {
      label: 'Inspections',
      icon: 'ListChecks',
      link: inspections,
    },
    {
      label: 'Deviations',
      // A plugin built against a newer list of icon names.
      icon: 'NotAnIconName' as NavIconName,
      link: ({ plant }) => ({ href: `/${plant}/quality/deviations` }),
    },
  ],
  module: defineWebModule({
    id: 'quality',
    version: '0.4.0',
    routes: (plantRoute) =>
      createRoute({ getParentRoute: () => plantRoute, path: 'quality', component: PingScreen }),
  }),
};

const maintenance: ShellModule = {
  label: 'Maintenance',
  order: 30,
  module: defineWebModule({
    id: 'maintenance',
    version: '0.4.0',
    routes: (plantRoute) => createRoute({ getParentRoute: () => plantRoute, path: 'maintenance' }),
  }),
};

/** A screen whose h1 names the plant's first page the user may open, as the shell gives it. */
function HomeScreen() {
  const { home } = useShell();
  return <h1>{home === undefined ? 'No first page' : `${home.label} at ${home.href}`}</h1>;
}

/** A module whose only entry needs a permission. */
const audit: ShellModule = {
  label: 'Audit',
  order: 5,
  links: [
    {
      label: 'Audit log',
      icon: 'ListChecks',
      link: ({ plant }) => ({ href: `/${plant}/audit` }),
      permission: 'core.audit:read',
    },
  ],
  module: defineWebModule({
    id: 'audit',
    version: '0.4.0',
    routes: (plantRoute) =>
      createRoute({ getParentRoute: () => plantRoute, path: 'audit', component: HomeScreen }),
  }),
};

/** The visible label of a sidebar group, which names its list of links. */
function groupLabel(list: HTMLElement): string | null | undefined {
  const id = list.getAttribute('aria-labelledby');
  return id === null ? undefined : document.getElementById(id)?.textContent;
}

/** The module groups of the sidebar's nav, Main. */
async function sidebarGroups(): Promise<HTMLElement[]> {
  const sidebar = await screen.findByRole('navigation', { name: 'Main' });
  return within(sidebar)
    .getAllByRole('list')
    .filter((list) => list.hasAttribute('aria-labelledby'));
}

describe('the shell', () => {
  it("E02-S05 the shell mounts each module's routes under $plant", async () => {
    renderShellAt('/plant-a/planning/board', [planning]);

    expect(await screen.findByRole('heading', { name: 'Board of plant-a' })).toBeDefined();
  });

  it('E04-S02 the sidebar has a group per module by their order, each with its links to the plant in the URL', async () => {
    renderShellAt('/plant-a/planning/board', [maintenance, planning, quality]);

    const groups = await sidebarGroups();
    expect(groups.map(groupLabel)).toEqual(['Quality', 'Planning', 'Maintenance']);
    expect(groups.map(linksIn)).toEqual([
      [
        ['Inspections', '/plant-a/quality'],
        ['Deviations', '/plant-a/quality/deviations'],
      ],
      [
        ['Planning board', '/plant-a/planning/board'],
        ['Production orders', '/plant-a/planning/orders'],
      ],
      [],
    ]);
  });

  it('E04-S02 #728 the demo sidebar lists Core before Planning, including Customer orders and Stock', async () => {
    const { fetch } = fakeApi(
      {
        CoreCompanies: demoCompanies,
        CoreViewer: () =>
          viewer(
            [
              'core.tool:read',
              'core.customer:read',
              'core.warehouse:read',
              'core.article:read',
              'planning.stock:read',
              'planning.customerOrder:read',
            ],
            [],
          ),
      },
      demoCompanies,
    );
    renderShellAt('/plant-a/articles', shellModules, { fetch });

    await screen.findByRole('link', { name: 'Customers' });
    const groups = await sidebarGroups();
    expect(groups.map(groupLabel)).toEqual(['Core', 'Planning']);
    expect(groups.map(linksIn)).toEqual([
      [
        ['Dashboard', '/plant-a'],
        ['Articles', '/plant-a/articles'],
        ['Article groups', '/plant-a/article-groups'],
        ['Routings', '/plant-a/routings'],
        ['Tools', '/plant-a/tools'],
        ['Customers', '/plant-a/customers'],
      ],
      [
        ['Planning board', '/plant-a/planning/board'],
        ['Order Gantt', '/plant-a/planning/order-gantt'],
        ['Job orders', '/plant-a/planning/job-orders'],
        ['Production orders', '/plant-a/planning/orders'],
        ['Customer orders', '/plant-a/planning/customer-orders'],
        ['Stock', '/plant-a/planning/stock'],
        ['Release orders', '/plant-a/planning/release'],
      ],
    ]);
  });

  it('#729 hides Tools when the viewer can read another restricted page but lacks core.tool:read', async () => {
    const modules = Promise.withResolvers<void>();
    let verified = false;
    const api = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () =>
        viewer(verified ? ['core.audit:read', 'core.tool:update'] : ['core.tool:read'], []),
    });
    renderShellAt('/plant-a/articles', [...shellModules, audit], {
      fetch: async (url, init) => {
        if (!init?.body) await modules.promise;
        return api.fetch(url, init);
      },
    });
    await screen.findByText('Loading plant formats…');
    await waitFor(() =>
      expect(api.seen.some((r) => r.operationName === 'CoreCompanies')).toBe(true),
    );
    expect(api.seen.some((r) => r.operationName === 'CoreViewer')).toBe(false);
    verified = true;
    modules.resolve();
    await screen.findByRole('link', { name: 'Audit log' });
    expect(screen.getByRole('link', { name: 'Routings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Tools' })).toBeNull();
  });

  it("E05-S06 the shell gives a page the plant's first sidebar entry the user may open, the way out of a page without access", async () => {
    // The permissions never arrive, so the entry that needs one stays out.
    const { fetch } = fakeApi({ CoreCompanies: companies });
    renderShellAt('/plant-a/audit', [audit, planning, quality], { fetch });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Inspections at /plant-a/quality' }),
    ).toBeDefined();
  });

  it('E04-S02 every nav entry shows an icon hidden from assistive technology, also for a name the web does not know', async () => {
    renderShellAt('/plant-a/planning/board', [quality, planning]);

    const groups = await sidebarGroups();
    const links = groups.flatMap((group) => within(group).getAllByRole('link'));
    expect(links).toHaveLength(4);
    for (const link of links) {
      expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('E04-S02 the current nav entry carries aria-current="page", and the entry of a page under it aria-current="true"', async () => {
    renderShellAt('/plant-a/planning/orders', [planning]);
    await screen.findByRole('heading', { level: 1, name: 'Production orders' });

    const [group] = await sidebarGroups();
    const current = (name: string) =>
      within(group as HTMLElement)
        .getByRole('link', { name })
        .getAttribute('aria-current');
    expect(current('Production orders')).toBe('page');
    expect(current('Planning board')).toBeNull();

    cleanup();
    renderShellAt('/plant-a/planning/orders/1001', [planning]);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    const [detailGroup] = await sidebarGroups();
    expect(
      within(detailGroup as HTMLElement)
        .getByRole('link', { name: 'Production orders' })
        .getAttribute('aria-current'),
    ).toBe('true');
  });

  it('E04-S02 the first Tab reaches the skip link, which moves focus to main', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/orders', [planning]);
    await screen.findByRole('heading', { level: 1, name: 'Production orders' });

    await user.tab();
    expect(focusedName()).toBe('Skip to main content');
    await user.keyboard('{Enter}');

    expect(document.activeElement).toBe(screen.getByRole('main'));
    await user.tab();
    expect(focusedName()).toBe('Search orders');
  });

  it('E04-S02 Tab moves through the skip link, the sidebar, the user button, the sidebar trigger, the breadcrumb, the page actions, Help and then the page', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/orders', [quality, planning]);
    await screen.findByRole('heading', { level: 1, name: 'Production orders' });
    // The route change focuses the h1, which Tab never stops on; start from the page's top.
    (document.activeElement as HTMLElement | null)?.blur();

    const names: string[] = [];
    for (let stop = 0; stop < 12; stop++) {
      await user.tab();
      names.push(focusedName());
    }

    expect(names).toEqual([
      'Skip to main content',
      'Inspections',
      'Deviations',
      'Planning board',
      'Production orders',
      expect.stringMatching(/, account$/),
      'Collapse sidebar',
      'Plant A',
      'Planning',
      'New order',
      'Help',
      'Search orders',
    ]);
  });

  it('E04-S02 the breadcrumb in the top bar starts with the plant, then the module and the page crumbs, and ends with the current page', async () => {
    renderShellAt('/plant-a/planning/orders/1001', [quality, planning]);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    const banner = screen.getByRole('banner');
    const breadcrumb = within(banner).getByRole('navigation', { name: 'Breadcrumb' });
    expect(
      within(breadcrumb)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Plant A', 'Planning', 'Production orders', 'Order 1001']);
    expect(
      within(breadcrumb)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Plant A', '/plant-a/quality'],
      ['Planning', '/plant-a/planning/board'],
      ['Production orders', '/plant-a/planning/orders'],
    ]);
    expect(within(breadcrumb).getByText('Order 1001').getAttribute('aria-current')).toBe('page');
    expect(document.title).toBe('Order 1001 · Plant A · NorthMES');
  });

  it('E04-S02 only the current page carries aria-current in the breadcrumb, also when a crumb links to a page above it', async () => {
    // The plant and module crumbs link to the first entry, Production orders, which is above the
    // order's page, as Articles is above an article.
    const ordersFirst: ShellModule = { ...planning, links: [...(planning.links ?? [])].reverse() };
    renderShellAt('/plant-a/planning/orders/1001', [ordersFirst]);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    const breadcrumb = within(screen.getByRole('banner')).getByRole('navigation', {
      name: 'Breadcrumb',
    });
    expect(
      [...breadcrumb.querySelectorAll('[aria-current]')].map((element) => [
        element.textContent,
        element.getAttribute('aria-current'),
      ]),
    ).toEqual([['Order 1001', 'page']]);
  });

  it('E04-S02 at 320 px the breadcrumb keeps the plant and the current page and leaves out the crumbs between, so it fits beside the page actions', async () => {
    setViewport(320, 640);
    renderShellAt('/plant-a/planning/orders/1001', [planning]);
    await screen.findByRole('heading', { level: 1, name: 'Order 1001' });

    const breadcrumb = within(screen.getByRole('banner')).getByRole('navigation', {
      name: 'Breadcrumb',
    });
    await waitFor(() =>
      expect(
        within(breadcrumb)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['Plant A', 'Order 1001']),
    );
    expect(within(breadcrumb).getByText('Order 1001').getAttribute('aria-current')).toBe('page');
  });

  it('E04-S02 the page actions sit in the top bar, and the h1 stays in main', async () => {
    renderShellAt('/plant-a/planning/orders', [planning]);
    await screen.findByRole('heading', { level: 1, name: 'Production orders' });

    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: 'New order' }),
    ).toBeDefined();
    expect(
      within(screen.getByRole('main')).getByRole('heading', {
        level: 1,
        name: 'Production orders',
      }),
    ).toBeDefined();
  });

  it('E04-S02 Collapse sidebar keeps focus while the sidebar becomes the rail, and its name and aria-expanded flip', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });

    const trigger = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const sidebarId = trigger.getAttribute('aria-controls');
    expect(sidebarId).not.toBeNull();
    expect(document.getElementById(sidebarId as string)).not.toBeNull();
    await user.click(trigger);

    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-label')).toBe('Expand sidebar');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('E04-S02 in the rail an entry shows its label in a tooltip on focus, and Escape closes the tooltip with focus kept', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });
    const trigger = screen.getByRole('button', { name: 'Collapse sidebar' });
    const link = screen.getByRole('link', { name: 'Production orders' });

    // In the labelled sidebar the label is on screen, so focus opens no tooltip.
    trigger.focus();
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(link);
    expect(screen.queryByRole('tooltip', { name: 'Production orders' })).toBeNull();

    await user.tab();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(trigger.getAttribute('aria-label')).toBe('Expand sidebar');
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(link);

    const tooltip = await screen.findByRole('tooltip', { name: 'Production orders' });
    expect(tooltip.textContent).toBe('Production orders');
    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByRole('tooltip', { name: 'Production orders' })).toBeNull(),
    );
    expect(document.activeElement).toBe(link);
  });

  // The sidebar draws no rule between module groups, under the plant switcher, above the user
  // button or along a nested group's entries, labelled, as the rail or as the sheet at 320 px:
  // read from computed border widths in e2e/design-rules.spec.ts.

  it('E04-S02 at 320 px Open navigation opens the sheet with focus on Close navigation, and Escape closes it with focus back on Open navigation', async () => {
    setViewport(320, 640);
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();

    const open = await screen.findByRole('button', { name: 'Open navigation' });
    expect(open.getAttribute('aria-haspopup')).toBe('dialog');
    open.focus();
    await user.keyboard('{Enter}');

    const sheet = await screen.findByRole('dialog', { name: 'Navigation' });
    expect(within(sheet).getByRole('navigation', { name: 'Main' })).toBeDefined();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(sheet).getByRole('button', { name: 'Close navigation' }),
      ),
    );
    expect(open.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Navigation' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(open));
    expect(open.getAttribute('aria-expanded')).toBe('false');
  });

  it('E04-S02 at 320 px an entry in the sheet closes the sheet and focus moves to the new h1', async () => {
    setViewport(320, 640);
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning, settings]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });

    await user.click(await screen.findByRole('button', { name: 'Open navigation' }));
    const sheet = await screen.findByRole('dialog', { name: 'Navigation' });
    await user.click(within(sheet).getByRole('link', { name: 'Settings' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Navigation' })).toBeNull());
    const heading = await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('E04-S02 the user menu switches the theme to dark, keeps the choice, and returns focus to the user button', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });

    const userButton = screen.getByRole('button', { name: /, account$/ });
    expect(userButton.getAttribute('aria-haspopup')).toBe('menu');
    userButton.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Light' }).getAttribute('aria-checked'),
    ).toBe('true');
    await user.click(within(menu).getByRole('menuitemradio', { name: 'Dark' }));

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('northmes-theme')).toBe('dark');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(userButton));
  });

  it('E04-S02 a page loads in the theme chosen before', async () => {
    localStorage.setItem('northmes-theme', 'dark');
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await user.click(screen.getByRole('button', { name: /, account$/ }));
    expect(
      (await screen.findByRole('menuitemradio', { name: 'Dark' })).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('E06-S06 a path change moves focus to the new h1, and a search change leaves focus where it is', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/planning/board', [planning, settings]);
    await screen.findByRole('heading', { name: 'Board of plant-a' });

    await user.click(screen.getByRole('link', { name: 'Settings' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    const button = screen.getByRole('button', { name: 'Show history' });
    await user.click(button);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(document.activeElement).toBe(button);
  });

  it('E06-S06 a path change to a page whose h1 cannot take focus moves focus to main', async () => {
    const user = userEvent.setup();
    renderShellAt('/plant-a/calendar', [planning, settings]);
    await screen.findByRole('heading', { level: 1, name: 'Settings' });

    await user.click(screen.getByRole('link', { name: 'Planning board' }));

    await screen.findByRole('heading', { name: 'Board of plant-a' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')));
  });

  it('E06-S13 holds plugin editors through a failed first read and saves 1,234 under verified formats', async () => {
    const first = Promise.withResolvers<Response>();
    const retry = Promise.withResolvers<Response>();
    const graphql = fakeApi({ CoreCompanies: companies, Ping: () => ({ ping: 'pong' }) });
    let attempts = 0;
    renderShellAt('/plant-a/quality', [quality], {
      fetch: async (url, init) => {
        if (init?.body) return graphql.fetch(url, init);
        if (++attempts === 1) return first.promise;
        if (attempts === 2) return retry.promise;
        return new Response(null, { status: 503 });
      },
    });
    await screen.findByRole('link', { name: 'Inspections' });
    expect(screen.queryByLabelText('Draft')).toBeNull();
    expect(screen.queryByLabelText('Factor')).toBeNull();
    await act(async () => first.resolve(new Response(null, { status: 503 })));
    const main = screen.getByRole('main');
    const failure = 'Could not verify the date, time and number formats for this plant.';
    await within(main).findByText(failure);
    await waitFor(() =>
      expect(document.getElementById('announcer-polite')?.textContent).toBe(failure),
    );
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(screen.queryByLabelText('Factor')).toBeNull();
    const user = userEvent.setup();
    await user.click(within(main).getByRole('button', { name: 'Retry plant formats' }));
    await waitFor(() => expect(attempts).toBe(2));
    expect(screen.queryByLabelText('Draft')).toBeNull();
    await act(async () =>
      retry.resolve(
        Response.json({
          plant: {
            id: '019a0000-0000-7000-8000-00000000a1a0',
            slug: 'plant-a',
            timeZone: 'Europe/Stockholm',
            presentation: { dateFormat: 'dmyDot', hourCycle: 'h23', numberFormat: 'commaPoint' },
          },
        }),
      ),
    );
    await screen.findByText('26.10.2026 00:05');
    expect(document.activeElement).toBe(main);
    const factor = screen.getByLabelText('Factor');
    await user.clear(factor);
    await user.type(factor, '1,234');
    window.dispatchEvent(new Event('online'));
    await screen.findByRole('button', { name: 'Retry plant formats' });
    expect(screen.getByDisplayValue('1,234')).toBe(factor);
    expect(screen.getByText('26.10.2026 00:05')).toBeDefined();
    await user.type(screen.getByLabelText('Reason'), 'New factor');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await screen.findByText('Settings saved.');
    expect(save).toHaveBeenCalledWith({ changes: '{"factor":1234}' });
  });

  it.each(['wrong slug', 'changed ID'])(
    'E06-S13 locks on %s while directory verification is stalled and through retries',
    async (kind) => {
      const auth = {
        token: async () => 'session',
        onUnauthenticated: vi.fn(),
        onPasswordChangeRequired: vi.fn(),
      };
      const original = { id: 'original', slug: 'plant-a' };
      let response = original;
      const fetch = async () => modulesFor(response);
      const { result, rerender } = renderHook(
        (ready: boolean) => usePlantFormats('plant-a', original.id, ready, auth, '', fetch),
        { initialProps: true },
      );
      await waitFor(() => expect(result.current.formats?.id).toBe(original.id));
      rerender(false);
      response =
        kind === 'wrong slug'
          ? { ...original, slug: 'plant-b' }
          : { ...original, id: 'replacement' };
      await act(async () => result.current.reconnect());
      expect(result.current.mismatch).toBe(true);
      response = original;
      await act(async () => result.current.reconnect());
      expect(result.current.mismatch).toBe(true);
      expect(result.current.formats?.id).toBe(original.id);
      rerender(true);
      expect(result.current.mismatch).toBe(false);
    },
  );

  it.each(['idle', 'reconnecting'])(
    'E06-S13 retries a verified plant missing from a shared directory update without losing the company draft (%s)',
    async (mode) => {
      opened.mockClear();
      const user = userEvent.setup();
      let missing = false;
      const api = fakeApi({
        CoreCompanies: () => {
          const directory = companies();
          if (missing) directory.coreCompanies[0]?.plants.shift();
          return directory;
        },
        CoreViewer: () => viewer([], []),
        Ping: () => ({ ping: 'original' }),
      });
      const started = Promise.withResolvers<void>();
      const pending = Promise.withResolvers<void>();
      let delay = false;
      renderShellAt(
        '/acme/plant-a/settings/checks/rules',
        [settingsModule('checks', 'Checks', 20, PingScreen)],
        {
          fetch: async (url, init) => {
            const response = await api.fetch(url, init);
            if (delay && String(url).includes('/web/modules?')) {
              started.resolve();
              await pending.promise;
            }
            return response;
          },
          companyScoped: true,
        },
      );
      const draft = await screen.findByLabelText('Draft');
      await user.type(draft, 'unsaved');
      const client = opened.mock.calls[0]?.[0];
      if (!client) throw new Error('Missing company client');
      if (mode === 'reconnecting') {
        delay = true;
        window.dispatchEvent(new Event('online'));
        await started.promise;
      }
      missing = true;
      await act(async () => {
        await client.query({ query: CoreCompanies, fetchPolicy: 'network-only' });
      });
      await screen.findByText(/Editing is paused/);
      await act(async () => pending.resolve());
      expect(screen.queryByDisplayValue('unsaved')).toBe(draft);
      expect(api.seen.filter((r) => r.operationName === 'CoreCompanies')).toHaveLength(2);
      await user.click(screen.getByRole('button', { name: 'Retry plant formats' }));
      const retry = await screen.findByRole('button', { name: 'Retry plant formats' });
      expect(screen.getByDisplayValue('unsaved')).toBe(draft);
      missing = false;
      await user.click(retry);
      await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
      expect(screen.getByDisplayValue('unsaved')).toBe(draft);
      expect(api.seen.filter((r) => r.operationName === 'CoreCompanies')).toHaveLength(4);
    },
  );

  it.each(['Cancel', 'Close', 'Escape alert', 'Escape dialog'])(
    'E06-S13 allows %s but blocks confirmation in a paused portal',
    async (dismiss) => {
      const user = userEvent.setup();
      const confirm = vi.fn(async () => {});
      const alert = dismiss === 'Cancel' || dismiss === 'Escape alert';
      function DialogPage() {
        const trigger = <Button>Open review</Button>;
        return alert ? (
          <ConfirmDialog
            trigger={trigger}
            title="Review"
            description="Review settings"
            confirmLabel="Apply"
            onConfirm={confirm}
          />
        ) : (
          <Dialog>
            <DialogTrigger render={trigger} />
            <DialogContent>
              <DialogTitle>Review</DialogTitle>
              <Button onClick={confirm}>Apply</Button>
            </DialogContent>
          </Dialog>
        );
      }
      const api = fakeApi({ CoreCompanies: companies, CoreViewer: () => viewer([], []) });
      let changed = false;
      renderShellAt(
        '/plant-a/settings/checks/rules',
        [settingsModule('checks', 'Checks', 20, DialogPage)],
        {
          fetch: async (url, init) =>
            changed && !init?.body
              ? modulesFor({ id: 'other', slug: 'plant-a' })
              : api.fetch(url, init),
        },
      );
      await user.click(await screen.findByRole('button', { name: 'Open review' }));
      const apply = await screen.findByRole('button', { name: 'Apply' });
      changed = true;
      window.dispatchEvent(new Event('online'));
      await screen.findByText(/Editing is paused/);
      await user.click(apply);
      expect(confirm).not.toHaveBeenCalled();
      if (dismiss.startsWith('Escape')) await user.keyboard('{Escape}');
      else await user.click(screen.getByRole('button', { name: dismiss }));
      await waitFor(() => expect(screen.queryByRole(alert ? 'alertdialog' : 'dialog')).toBeNull());
      expect(screen.getByRole('button', { name: 'Retry plant formats' })).toBeDefined();
    },
  );

  it.each(['mismatch', 'retirement', 'company settings mismatch'])(
    'E06-S13 cancels dispatched saves on %s even if fetch returns success later',
    async (cause) => {
      opened.mockClear();
      const api = fakeApi({
        CoreCompanies: companies,
        CoreViewer: () => viewer([], []),
        Ping: () => ({ ping: 'original' }),
      });
      const dispatched = Promise.withResolvers<AbortSignal | undefined | null>();
      const late = Promise.withResolvers<Response>();
      let changed = false;
      const company = cause === 'company settings mismatch';
      const router = renderShellAt(
        company ? '/plant-a/settings/checks/rules' : '/plant-a/quality',
        [quality, settingsModule('checks', 'Checks', 20, PingScreen)],
        {
          fetch: async (url, init) => {
            if (String(init?.body).includes('SaveFactor')) {
              dispatched.resolve(init?.signal);
              return late.promise;
            }
            if (changed && !init?.body) return modulesFor({ id: 'other', slug: 'plant-a' });
            return api.fetch(url, init);
          },
        },
      );
      await screen.findByText('The API answered original');
      expect(api.seen.find((r) => r.operationName === 'Ping')?.plant).toBe(
        company ? null : 'plant-a',
      );
      const client = opened.mock.calls[0]?.[0];
      if (!client) throw new Error('Missing plant client');
      const announceSuccess = vi.fn();
      const update = vi.fn();
      const saved = client
        .mutate({
          mutation: gql`mutation SaveFactor { saveFactor }`,
          update,
        })
        .then(
          async () => {
            announceSuccess('Settings saved.');
            await router.navigate({ href: `${inspections({ plant: 'plant-a' }).href}?saved=true` });
            return 'saved';
          },
          () => 'cancelled',
        );
      const signal = await dispatched.promise;
      if (cause !== 'retirement') {
        changed = true;
        window.dispatchEvent(new Event('online'));
        await screen.findByRole('button', { name: 'Retry plant formats' });
        changed = false;
        await userEvent.setup().click(screen.getByRole('button', { name: 'Retry plant formats' }));
        await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
      } else {
        await act(() => router.navigate(inspections({ plant: 'plant-b' })));
        await screen.findByText('The API answered original');
      }
      const href = router.state.location.href;
      await act(async () => {
        late.resolve(Response.json({ data: { saveFactor: true } }));
        await saved;
      });
      expect(announceSuccess).not.toHaveBeenCalled();
      expect(router.state.location.href).toBe(href);
      expect(update).not.toHaveBeenCalled();
      expect(signal?.aborted).toBe(true);
      expect(await saved).toBe('cancelled');
    },
  );

  it.each(['replacement', 'original'])(
    'E06-S13 a draft and cached permissions belong to the verified plant at a reused address (%s)',
    async (outcome) => {
      save.mockClear();
      opened.mockClear();
      const user = userEvent.setup();
      const nextViewer = Promise.withResolvers<void>();
      const id = '019a0000-0000-7000-8000-00000000a1a0';
      let directoryId = id;
      let modulesId = id;
      const api = fakeApi({
        CoreCompanies: () => ({
          coreCompanies: companies().coreCompanies.map((c) => ({
            ...c,
            plants: [
              {
                __typename: 'Plant',
                id: directoryId,
                slug: 'plant-a',
                name: directoryId === id ? 'Original' : 'Replacement',
              },
            ],
          })),
        }),
        CoreViewer: () => viewer(directoryId === id ? ['core.audit:read'] : [], []),
        Ping: () => ({ ping: directoryId === id ? 'original' : 'replacement' }),
        SaveFactor: () => ({ saveFactor: true }),
      });
      renderShellAt('/acme/plant-a/quality', [quality, audit], {
        companyScoped: true,
        fetch: async (url, init) => {
          if (!init?.body) return modulesFor({ id: modulesId, slug: 'plant-a' });
          if (directoryId !== id && String(init.body).includes('CoreViewer'))
            await nextViewer.promise;
          return api.fetch(url, init);
        },
      });
      await screen.findByText('The API answered original');
      await screen.findByRole('link', { name: 'Audit log' });
      const original = opened.mock.calls[0]?.[0];
      if (!original) throw new Error('Missing plant client');
      const autosave = (fetchOptions = {}) =>
        original.mutate({
          mutation: gql`mutation SaveFactor { saveFactor }`,
          context: { fetchOptions },
        });
      const factor = screen.getByLabelText('Factor');
      await user.clear(factor);
      await user.type(factor, '42');
      await user.type(screen.getByLabelText('Reason'), 'Original draft');
      const form = factor.closest('form');
      if (!form) throw new Error('Missing settings form');
      modulesId = 'replacement';
      window.dispatchEvent(new Event('online'));
      const retry = await screen.findByRole('button', { name: 'Retry plant formats' });
      await expect(autosave()).rejects.toThrow();
      if (outcome === 'original') await expect(autosave(connectionProbe)).rejects.toThrow();
      expect(api.seen.some((r) => r.operationName === 'SaveFactor')).toBe(false);
      if (outcome === 'original') {
        await act(async () => {
          fireEvent.submit(form);
        });
        expect(save).not.toHaveBeenCalled();
        expect(screen.queryByRole('link', { name: 'Audit log' })).toBeNull();
        expect(screen.getByDisplayValue('42')).toBe(factor);
        modulesId = id;
        await user.click(retry);
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: 'Retry plant formats' })).toBeNull(),
        );
        expect(screen.getByDisplayValue('42')).toBe(factor);
        expect(screen.getByDisplayValue('Original draft')).toBeDefined();
        expect(screen.getByRole('link', { name: 'Audit log' })).toBeDefined();
        await user.click(screen.getByRole('button', { name: 'Save settings' }));
        await screen.findByText('Settings saved.');
        expect(save).toHaveBeenCalledWith({ changes: '{"factor":42}' });
        return;
      }
      directoryId = modulesId;
      await user.click(retry);
      await screen.findByText('The API answered replacement');
      expect(screen.queryByRole('link', { name: 'Audit log' })).toBeNull();
      expect(screen.queryByDisplayValue('Original draft')).toBeNull();
      expect(screen.getByLabelText('Factor')).toHaveProperty('value', '1');
      expect(original.readQuery({ query: pingQuery })).toBeNull();
      await expect(autosave()).rejects.toThrow();
      expect(api.seen.some((r) => r.operationName === 'SaveFactor')).toBe(false);
      nextViewer.resolve();
      await waitFor(() =>
        expect(api.seen.filter((r) => r.operationName === 'CoreViewer')).toHaveLength(2),
      );
      expect(screen.queryByRole('link', { name: 'Audit log' })).toBeNull();
      expect(save).not.toHaveBeenCalled();
    },
  );

  it.each(['original', 'replacement'])(
    'E06-S13 defers board recovery until identity verification (%s)',
    async (result) => {
      const refresh = vi.fn();
      const reconcile = vi.fn();
      const loaded = new Set(['job']);
      function Board() {
        const { data, refetch, error } = useQuery(pingQuery);
        useBoardRefresh(
          'before',
          loaded,
          () => {
            refresh();
            void refetch().catch(() => {});
          },
          undefined,
          undefined,
          reconcile,
        );
        return <p>{error ? 'Board error' : data?.ping}</p>;
      }
      const board = {
        ...quality,
        module: defineWebModule({
          id: 'quality',
          version: '0.4.0',
          routes: (parent) =>
            createRoute({ getParentRoute: () => parent, path: 'quality', component: Board }),
        }),
      };
      let attempts = 0;
      let polls = 0;
      let rows = 0;
      const verify = Promise.withResolvers<void>();
      const api = fakeApi({
        CoreCompanies: () => {
          const directory = companies();
          const plant = directory.coreCompanies[0]?.plants[0];
          if (plant && attempts > 1 && result === 'replacement') plant.id = 'replacement';
          return directory;
        },
        Ping: () => ({ ping: ++rows === 1 ? 'Initial rows' : 'Fresh rows' }),
        PlanningBoardChanges: () => ({
          planningBoardChanges: {
            cursor: 'after',
            changedJobOrderIds: [],
            outsideProductionOrderIds: [],
          },
        }),
      });
      vi.useFakeTimers();
      try {
        renderShellAt('/plant-a/quality', [board], {
          fetch: async (url, init) => {
            if (!init?.body) {
              if (++attempts === 2) return modulesFor({ slug: 'plant-a', id: 'replacement' });
              if (attempts === 3) {
                await verify.promise;
                if (result === 'replacement')
                  return modulesFor({ slug: 'plant-a', id: 'replacement' });
              }
            }
            if (String(init?.body).includes('PlanningBoardChanges') && ++polls === 1)
              return new Response(null, { status: 503 });
            return api.fetch(url, init);
          },
        });
        const tick = async (ms: number) =>
          act(async () => {
            await vi.advanceTimersByTimeAsync(ms);
          });
        await tick(100);
        expect(screen.getByText('Initial rows')).toBeDefined();
        window.dispatchEvent(new Event('online'));
        await tick(100);
        expect(screen.getByText(/Editing is paused/)).toBeDefined();
        await tick(2500);
        expect(attempts).toBe(3);
        expect(refresh).not.toHaveBeenCalled();
        expect(reconcile).not.toHaveBeenCalled();
        verify.resolve();
        await tick(2000);
        expect(screen.getByText('Fresh rows')).toBeDefined();
        expect(rows).toBe(2);
        expect(refresh).toHaveBeenCalledTimes(result === 'original' ? 1 : 0);
        expect(reconcile).toHaveBeenCalledTimes(result === 'original' ? 1 : 0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(['browser', 'board'])(
    'E06-S13 rejects a different company’s plant and recovers a failed directory refresh on %s reconnect',
    async (source) => {
      const reconnect = async () => {
        if (source === 'board') {
          window.dispatchEvent(new Event('test-board-poll'));
        } else {
          window.dispatchEvent(new Event('online'));
        }
      };
      const directory = Promise.withResolvers<Response>();
      let directoryReads = 0;
      const read = vi.fn((id: string, dateFormat: string) =>
        Response.json({
          plant: {
            id,
            slug: 'works',
            timeZone: null,
            presentation: { dateFormat, hourCycle: 'h23', numberFormat: 'commaPoint' },
          },
        }),
      );
      const graphql = fakeApi({ Ping: () => ({ ping: 'pong' }) });
      renderShellAt('/west/works/quality', [quality], {
        companyScoped: true,
        fetch: async (url, init) => {
          if (!init?.body) {
            const attempt = read.mock.calls.length;
            return read(
              [0, 2].includes(attempt) ? 'east-id' : 'west-id',
              attempt === 4 ? 'dmyDot' : 'iso',
            );
          }
          if (String(init.body).includes('CoreCompanies')) {
            if (++directoryReads === 3) return new Response(null, { status: 503 });
            return (await directory.promise).clone();
          }
          return graphql.fetch(url, init);
        },
      });
      await waitFor(() => expect(read).toHaveBeenCalledOnce());
      expect(screen.queryByLabelText('Draft')).toBeNull();
      await act(async () =>
        directory.resolve(
          Response.json({
            data: {
              coreCompanies: [
                {
                  __typename: 'Company',
                  id: 'west',
                  name: 'West',
                  slug: 'west',
                  dataLanguage: null,
                  plants: [{ __typename: 'Plant', id: 'west-id', slug: 'works', name: 'Works' }],
                },
              ],
            },
          }),
        ),
      );
      const retry = await screen.findByRole('button', { name: 'Retry plant formats' });
      expect(screen.queryByLabelText('Factor')).toBeNull();
      await userEvent.setup().click(retry);
      const draft = await screen.findByLabelText('Draft');
      await userEvent.setup().type(draft, 'unsaved');
      await reconnect();
      await userEvent
        .setup()
        .click(await screen.findByRole('button', { name: 'Retry plant formats' }));
      await screen.findByRole('button', { name: 'Retry plant formats' });
      expect(directoryReads).toBe(3);
      expect(screen.getByDisplayValue('unsaved')).toBe(draft);
      await reconnect();
      await screen.findByText('25.10.2026 23:05');
      expect(directoryReads).toBe(4);
      expect(screen.queryByRole('button', { name: 'Retry plant formats' })).toBeNull();
      expect(screen.getByDisplayValue('unsaved')).toBe(draft);
    },
  );

  it.each(['added', 'still missing'])(
    'E06-S13 checks a cached miss once when modules resolves a plant (%s)',
    async (outcome) => {
      let reads = 0;
      const modules = Promise.withResolvers<void>();
      const directory = Promise.withResolvers<void>();
      const expectLoading = () => {
        expect(document.title).not.toContain('Page not found');
        expect(screen.queryByRole('heading', { name: 'Page not found' })).toBeNull();
        expect(within(screen.getByRole('main')).getByText('Loading plant formats…')).toBeDefined();
        expect(screen.queryByLabelText('Factor')).toBeNull();
      };
      const api = fakeApi({
        CoreCompanies: () => {
          const result = companies();
          if (++reads === 1 || outcome === 'still missing') result.coreCompanies[0]?.plants.pop();
          return result;
        },
        Ping: () => ({ ping: 'pong' }),
      });
      const router = renderShellAt('/plant-a/quality', [quality], {
        fetch: async (url, init) => {
          if (String(url).endsWith('modules?plant=plant-b')) await modules.promise;
          const response = await api.fetch(url, init);
          if (reads === 2 && String(init?.body).includes('CoreCompanies')) await directory.promise;
          return response;
        },
      });
      await screen.findByLabelText('Factor');
      await act(() => router.navigate(inspections({ plant: 'plant-b' })));
      expectLoading();
      modules.resolve();
      await waitFor(() => expect(reads).toBe(2));
      expectLoading();
      directory.resolve();
      if (outcome === 'added') {
        await screen.findByLabelText('Factor');
        expect(document.title).not.toContain('Page not found');
        expect(api.seen.filter((r) => r.operationName === 'Ping').map((r) => r.plant)).toEqual([
          'plant-a',
          'plant-b',
        ]);
      } else {
        await screen.findByRole('heading', { name: 'Page not found' });
        expect(document.title).toBe('Page not found · NorthMES');
        expect(screen.queryByLabelText('Factor')).toBeNull();
      }
      expect(reads).toBe(2);
    },
  );

  it('E06-S13 retries both reads after a stale directory ID and waits for the replacement ID', async () => {
    const updated = Promise.withResolvers<void>();
    let directories = 0;
    let modules = 0;
    const api = fakeApi({
      CoreCompanies: () => {
        const result = companies();
        const first = result.coreCompanies[0]?.plants[0];
        if (directories === 1 && first) first.id = 'old-id';
        return result;
      },
      Ping: () => ({ ping: 'pong' }),
    });
    renderShellAt('/plant-a/quality', [quality], {
      fetch: async (url, init) => {
        if (!init?.body) modules++;
        if (String(init?.body).includes('CoreCompanies') && ++directories > 1)
          await updated.promise;
        return api.fetch(url, init);
      },
    });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Retry plant formats' }));
    await waitFor(() => expect([directories, modules]).toEqual([2, 2]));
    expect(screen.queryByLabelText('Factor')).toBeNull();
    updated.resolve();
    await screen.findByLabelText('Factor');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['failed', 'stalled'])(
    'E06-S13 reconnect retries a %s directory without a click',
    async (failure) => {
      const api = fakeApi({ CoreCompanies: companies, Ping: () => ({ ping: 'pong' }) });
      let reads = 0;
      renderShellAt('/plant-a/quality', [quality], {
        fetch: async (url, init) => {
          if (String(init?.body).includes('CoreCompanies') && ++reads === 1) {
            if (failure === 'failed') return new Response(null, { status: 503 });
            return new Promise<Response>(() => {});
          }
          return api.fetch(url, init);
        },
      });
      if (failure === 'failed') await screen.findByRole('button', { name: 'Retry plant formats' });
      else await waitFor(() => expect(reads).toBe(1));
      expect(screen.queryByLabelText('Factor')).toBeNull();
      window.dispatchEvent(new Event('online'));
      await screen.findByLabelText('Factor');
      expect(reads).toBe(2);
    },
  );

  it('E06-S13 a quick bootstrap leaves the shared announcement queue quiet', async () => {
    const region = document.getElementById('announcer-polite');
    const before = region?.textContent;
    vi.useFakeTimers();
    try {
      renderShellAt('/plant-a/quality', [quality], {
        fetch: fakeApi({ CoreCompanies: companies, Ping: () => ({ ping: 'pong' }) }).fetch,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(screen.getByLabelText('Factor')).toBeDefined();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(document.getElementById('announcer-polite')?.textContent).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('E06-S13 leaving a refused plant clears its not-found title while the next plant loads', async () => {
    const api = fakeApi({ CoreCompanies: companies, Ping: () => ({ ping: 'pong' }) });
    const modules = Promise.withResolvers<void>();
    const router = renderShellAt('/plant-x/quality', [quality], {
      fetch: async (url, init) => {
        if (String(url).endsWith('modules?plant=plant-a')) await modules.promise;
        return api.fetch(url, init);
      },
    });
    await screen.findByRole('heading', { name: 'Page not found' });
    await act(() => router.navigate(inspections({ plant: 'plant-a' })));
    expect(document.title).not.toContain('Page not found');
    expect(within(screen.getByRole('main')).getByText('Loading plant formats…')).toBeDefined();
    modules.resolve();
    await screen.findByLabelText('Factor');
  });

  it.each(['modules', 'directory', 'modules after a directory miss'])(
    'E06-S13 a stalled %s read offers retry without opening the editor',
    async (stalled) => {
      const pending = Promise.withResolvers<Response>();
      let blocked = true;
      const api = fakeApi({
        CoreCompanies: () =>
          blocked && stalled === 'modules after a directory miss'
            ? { coreCompanies: [] }
            : companies(),
        Ping: () => ({ ping: 'pong' }),
      });
      vi.useFakeTimers();
      try {
        renderShellAt('/plant-a/quality', [quality], {
          fetch: async (url, init) => {
            if (
              blocked &&
              (stalled === 'directory' ? String(init?.body).includes('CoreCompanies') : !init?.body)
            ) {
              return pending.promise;
            }
            return api.fetch(url, init);
          },
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2000);
        });
        const main = screen.getByRole('main');
        expect(within(main).getByText('Loading plant formats…')).toBeDefined();
        expect(within(main).queryByRole('status')).toBeNull();
        expect(document.getElementById('announcer-polite')?.textContent).toBe(
          'Loading plant formats…',
        );
        await act(async () => {
          await vi.advanceTimersByTimeAsync(13000);
        });
        expect(screen.getByRole('button', { name: 'Retry plant formats' })).toBeDefined();
        expect(screen.queryByLabelText('Factor')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
      blocked = false;
      await userEvent.setup().click(screen.getByRole('button', { name: 'Retry plant formats' }));
      await screen.findByLabelText('Factor');
    },
  );

  it('E06-S13 keeps formats separate for identical plant slugs and refreshes in place', async () => {
    const calls: string[] = [];
    const pending = Promise.withResolvers<Response>();
    const graphql = fakeApi({
      Ping: () => ({ ping: 'pong' }),
      CoreCompanies: () => ({
        coreCompanies: ['east', 'west'].map((slug) => ({
          __typename: 'Company',
          id: slug,
          name: slug,
          slug,
          dataLanguage: null,
          plants: [{ __typename: 'Plant', id: `${slug}-id`, slug: 'works', name: 'Works' }],
        })),
      }),
    });
    const answer = (owner: string, dateFormat: string) =>
      Response.json({
        plant: {
          id: `${owner}-id`,
          slug: 'works',
          timeZone: null,
          presentation: { dateFormat, hourCycle: 'h23', numberFormat: 'commaPoint' },
        },
      });
    const router = renderShellAt('/east/works/quality', [quality], {
      companyScoped: true,
      fetch: async (url, init) => {
        if (init?.body) return graphql.fetch(url, init);
        calls.push(String(url));
        if (calls.length === 1) return pending.promise;
        return answer('west', calls.length === 2 ? 'dmyDot' : 'mdySlash');
      },
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByLabelText('Draft')).toBeNull();
    await act(() => router.navigate(inspections({ plant: 'west/works' })));
    await screen.findByText('25.10.2026 23:05');
    await act(async () => pending.resolve(answer('east', 'dmySlash')));
    expect(screen.getByText('25.10.2026 23:05')).toBeDefined();
    await userEvent.setup().type(screen.getByLabelText('Draft'), 'unfinished');
    window.dispatchEvent(new Event('online'));
    await screen.findByText('10/25/2026 23:05');
    expect(screen.getByDisplayValue('unfinished')).toBeDefined();
    expect(calls).toEqual([
      '/api/v1/web/modules?plant=east%2Fworks',
      '/api/v1/web/modules?plant=west%2Fworks',
      '/api/v1/web/modules?plant=west%2Fworks',
    ]);
  });

  it('loads signed-in plant formats at apiUrl even when no navigation entry needs permissions', async () => {
    const modulesUrl = 'https://api.northmes.test/base/api/v1/web/modules?plant=plant-b';
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
      url === modulesUrl
        ? new Response(
            JSON.stringify({
              plant: {
                id: '019a0000-0000-7000-8000-00000000a1b0',
                slug: 'plant-b',
                timeZone: 'Europe/Stockholm',
                presentation: {
                  dateFormat: 'dmyDot',
                  hourCycle: 'h12',
                  numberFormat: 'spaceComma',
                },
              },
            }),
          )
        : new Response(JSON.stringify({ data: { ...companies(), ping: 'pong' } }), {
            headers: { 'content-type': 'application/graphql-response+json' },
          }),
    );

    renderShellAt('/plant-b/quality', [quality], {
      fetch,
      apiUrl: 'https://api.northmes.test/base/',
    });

    expect(await screen.findByText('The API answered pong')).toBeDefined();
    // The shell also reads the user's plants, with a client that names no plant.
    const plantOf = ([, init]: Parameters<typeof globalThis.fetch>) => [
      (JSON.parse(String(init?.body)) as { operationName: string }).operationName,
      new Headers(init?.headers).get('x-northmes-plant'),
    ];
    const boot = fetch.mock.calls.filter(([url]) => url === modulesUrl);
    expect(boot).toHaveLength(1);
    expect(new Headers(boot[0]?.[1]?.headers).get('authorization')).toBe('Bearer jwt-1');
    expect(await screen.findByText('26.10.2026 12:05 am')).toBeDefined();
    const graphql = fetch.mock.calls.filter(([url]) => url !== modulesUrl);
    expect(graphql.map(([url]) => url)).toEqual([
      'https://api.northmes.test/base/graphql',
      'https://api.northmes.test/base/graphql',
    ]);
    expect(graphql.map(plantOf).sort()).toEqual([
      ['CoreCompanies', null],
      ['Ping', 'plant-b'],
    ]);
  });
});
