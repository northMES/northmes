// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { linkEntry } from '@northmes/contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { type PlantRoute, type SettingsRoute, useShell } from '@northmes/web-sdk';
import {
  createRoute,
  Link,
  lazyRouteComponent,
  Outlet,
  type RouteComponent,
  useLocation,
} from '@tanstack/react-router';
import { useContext, useState } from 'react';
import { ExamplePlant } from '../../example-plant.ts';
import { PlantAccessContext } from '../../plant-access.ts';
import { PageFrame } from '../../ui/components/page-frame/index.ts';
import { PlantFormatsPending } from '../../ui/lib/plant-formats-pending.ts';
import { boardFieldsSearch } from './board-fields-search.ts';
import { customerOrderPageSearch } from './customer-order-page-search.ts';
import { boardSearch, ganttSearch } from './gantt-search.ts';
import { plantJobsSearch, sharedJobsSearch } from './job-orders-search.ts';
import { newCustomerOrderSearch, newOrderSearch } from './new-order-search.ts';
import { customerOrderListSearch, orderListSearch, urlSearchOf } from './order-list-search.ts';
import { orderPageSearch } from './order-page-search.ts';
import { createDraftStore, PlanningDraftProvider } from './planning-draft.tsx';
import { planningRulesSearch } from './planning-rules-search.ts';
import {
  stockArticleSearch,
  stockSearch,
  urlSearchOf as urlSearchOfStock,
} from './stock-search.ts';
import { usePlanningSearch } from './use-planning-search.ts';

function customerPage(Example: RouteComponent, page: 'list' | 'detail' | 'new') {
  const Live = lazyRouteComponent(
    () => import('./screens.ts'),
    page === 'list'
      ? 'PlantCustomerOrders'
      : page === 'new'
        ? 'PlantNewCustomerOrder'
        : 'PlantCustomerOrder',
  );
  function CustomerPage() {
    const examples = useContext(ExamplePlant);
    const { plant } = useShell();
    const { search, pathname } = useLocation();
    if (examples && search.source !== 'plant') return <Example />;
    if (
      ['preview', 'volume', 'supply', 'line'].some((k) => Object.hasOwn(search, k)) ||
      (Object.hasOwn(search, 'source') && search.source !== 'plant')
    )
      return (
        <PageFrame title="Customer order preview unavailable">
          <Link
            className="text-link underline"
            to={planningLinks.customerOrders({ plant }).href}
            search={examples ? { source: 'plant' } : {}}
          >
            Open live customer orders
          </Link>
        </PageFrame>
      );
    return <LivePage key={pathname} />;
  }
  function LivePage() {
    const current = useContext(PlantAccessContext);
    const pending = useContext(PlantFormatsPending);
    // The shell blocks events and requests during verification and remounts
    // the outlet on a new plant ID. Keep only this page's editor mounted.
    const [verified, setVerified] = useState<typeof current>();
    const allowed = current?.permissions?.has('planning.customerOrder:read') && !current.error;
    const next = allowed ? current : undefined;
    if (!pending && verified !== next) setVerified(next);
    const access = pending ? verified : current;
    if (access?.error)
      return (
        <PageFrame
          title="Customer orders"
          state={{
            status: 'error',
            title: 'Could not load permissions',
            error: access.error,
            onRetry: access.retry,
          }}
        >
          {null}
        </PageFrame>
      );
    if (!access?.permissions)
      return (
        <PageFrame title="Customer orders" state={{ status: 'loading' }}>
          Loading permissions…
        </PageFrame>
      );
    if (!access.permissions.has('planning.customerOrder:read'))
      return (
        <PageFrame title="No access to customer orders">
          You cannot read customer orders at this plant.
        </PageFrame>
      );
    return (
      <PlantAccessContext.Provider value={access}>
        <Live />
      </PlantAccessContext.Provider>
    );
  }
  CustomerPage.preload = async () => {
    await Promise.all([Example.preload?.(), Live.preload?.()]);
  };
  return CustomerPage;
}

const PlantProductionOrders = lazyRouteComponent(
  () => import('./screens.ts'),
  'PlantProductionOrdersScreen',
);
const ProductionOrders = lazyRouteComponent(() => import('./screens.ts'), 'ProductionOrdersScreen');
const ReleaseOrders = lazyRouteComponent(() => import('./screens.ts'), 'ReleaseOrdersScreen');
Orders.preload = async () => {
  await Promise.all([ProductionOrders.preload?.(), PlantProductionOrders.preload?.()]);
};
function Orders() {
  return usePlanningSearch().source === 'plant' ? <PlantProductionOrders /> : <ProductionOrders />;
}

const PlantStock = lazyRouteComponent(() => import('./screens.ts'), 'PlantStockScreen');
function Stock() {
  const { plant } = useShell();
  const { search } = useLocation();
  const examples = useContext(ExamplePlant);
  if (
    !Object.hasOwn(search, 'preview') &&
    (!Object.hasOwn(search, 'source') || search.source === 'plant')
  )
    return <PlantStock key={plant} />;
  if (examples && (search.preview === 'g1' || stockArticleSearch(search).preview))
    return <Outlet />;
  return (
    <PageFrame title="Preview unavailable">
      <p>
        This link cannot show example stock here. Recording a live count changes the plant’s stock
        history.
      </p>
      <Link className="text-link underline" to={planningLinks.stock({ plant }).href} search={{}}>
        Open live Stock
      </Link>
    </PageFrame>
  );
}

/**
 * The planning module's routes under the shell's $plant route. Each route takes its path from its
 * entry in planningLinks, so a path is written once, in the link manifest (ADR 0062). The top
 * route's path is the manifest's own, the module id. The screens load lazily from screens.ts. The
 * Gantt page keeps its view state in the URL: zoom, from, order and chain (plan 18); the board
 * route keeps the same keys. The top route holds the planner's drafts for the pages under it.
 */
export function planningRoutes(plantRoute: PlantRoute) {
  // The planner's drafts live as long as the router, so a move made on one planning page shows on
  // the others and stays while the planner visits a page of another module.
  const drafts = createDraftStore();
  const planningRoute = createRoute({
    getParentRoute: () => plantRoute,
    path: linkEntry(planningLinks).path,
    component: () => (
      <PlanningDraftProvider store={drafts}>
        <Outlet />
      </PlanningDraftProvider>
    ),
  });
  const tableSearch = (raw: Record<string, unknown>) =>
    urlSearchOf(raw.source === 'plant' ? plantJobsSearch(raw) : sharedJobsSearch(raw));
  const jobKeys = ['equipment', 'article'];
  const timelineKeys = ['order', 'chain'];
  const boardRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.board).path,
    staticData: { plantScopedPaging: true, plantSelection: [...timelineKeys, 'move', ...jobKeys] },
    validateSearch: (raw: Record<string, unknown>) =>
      raw.view === 'table' ? { ...tableSearch(raw), view: 'table' } : boardSearch(raw),
    component: lazyRouteComponent(() => import('./screens.ts'), 'BoardScreen'),
  });
  const releaseRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.release).path,
    staticData: { plantScopedPaging: true },
    validateSearch: linkEntry(planningLinks.release).search,
    component: ReleaseOrders,
  });
  const ganttRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.gantt).path,
    staticData: { plantSelection: timelineKeys },
    validateSearch: ganttSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'GanttScreen'),
  });
  // The job order table keeps its view as the order lists do, with no range (ADR 0091), and its
  // filters as the URL's comma lists.
  const jobOrdersRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.jobOrders).path,
    staticData: { plantScopedPaging: true, plantSelection: jobKeys },
    validateSearch: tableSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'JobOrdersScreen'),
  });
  // The production orders: the list (its index route comes with the lists), each order's page
  // with its open tab in the URL (design ui-222), and its edit page.
  const ordersRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.orders).path,
  });
  // The list keeps its filters as the URL's comma lists, so the router writes them back as such.
  const orderListRoute = createRoute({
    getParentRoute: () => ordersRoute,
    path: '/',
    staticData: {
      plantScopedPaging: true,
      plantSelection: ['order', 'occurrence', 'details', 'article', 'customer'],
    },
    validateSearch: (raw: Record<string, unknown>) => urlSearchOf(orderListSearch(raw)),
    component: Orders,
  });
  // The demo and live pages share URLs. Line cursors belong to the current plant.
  const customerOrdersRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.customerOrders).path,
    component: Outlet,
  });
  const customerOrderListRoute = createRoute({
    getParentRoute: () => customerOrdersRoute,
    path: '/',
    staticData: { plantScopedPaging: true },
    validateSearch: (raw: Record<string, unknown>) => urlSearchOf(customerOrderListSearch(raw)),
    component: customerPage(
      lazyRouteComponent(() => import('./screens.ts'), 'CustomerOrdersScreen'),
      'list',
    ),
  });
  const customerOrderRoute = createRoute({
    getParentRoute: () => customerOrdersRoute,
    path: linkEntry(planningLinks.customerOrders.customerOrder).path,
    validateSearch: customerOrderPageSearch,
    component: customerPage(
      lazyRouteComponent(() => import('./screens.ts'), 'CustomerOrderScreen'),
      'detail',
    ),
  });
  const newOrderRoute = createRoute({
    getParentRoute: () => ordersRoute,
    path: linkEntry(planningLinks.orders.new).path,
    validateSearch: newOrderSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'NewOrderScreen'),
  });
  const newCustomerOrderRoute = createRoute({
    getParentRoute: () => customerOrdersRoute,
    path: linkEntry(planningLinks.customerOrders.new).path,
    validateSearch: newCustomerOrderSearch,
    component: customerPage(
      lazyRouteComponent(() => import('./screens.ts'), 'NewCustomerOrderScreen'),
      'new',
    ),
  });
  const orderRoute = createRoute({
    getParentRoute: () => ordersRoute,
    path: linkEntry(planningLinks.orders.order).path,
  });
  const orderPageRoute = createRoute({
    getParentRoute: () => orderRoute,
    path: '/',
    validateSearch: orderPageSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'OrderScreen'),
  });
  const editOrderRoute = createRoute({
    getParentRoute: () => orderRoute,
    path: linkEntry(planningLinks.orders.order.edit).path,
    component: lazyRouteComponent(() => import('./screens.ts'), 'EditOrderScreen'),
  });
  // Only an explicit demo preview reaches the example routes below.
  const stockRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.stock).path,
    component: Stock,
  });
  const stockListRoute = createRoute({
    getParentRoute: () => stockRoute,
    path: '/',
    staticData: { plantScopedPaging: true },
    validateSearch: (raw: Record<string, unknown>) => urlSearchOfStock(stockSearch(raw)),
    component: lazyRouteComponent(() => import('./screens.ts'), 'StockScreen'),
  });
  const stockArticleRoute = createRoute({
    getParentRoute: () => stockRoute,
    path: linkEntry(planningLinks.stock.article).path,
    validateSearch: stockArticleSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'StockArticleScreen'),
  });
  return planningRoute.addChildren([
    boardRoute,
    releaseRoute,
    ganttRoute,
    jobOrdersRoute,
    ordersRoute.addChildren([
      orderListRoute,
      newOrderRoute,
      orderRoute.addChildren([orderPageRoute, editOrderRoute]),
    ]),
    customerOrdersRoute.addChildren([
      customerOrderListRoute,
      newCustomerOrderRoute,
      customerOrderRoute,
    ]),
    stockRoute.addChildren([stockListRoute, stockArticleRoute]),
  ]);
}

// Inspect the original URL before a validator can drop an unsupported preview value.
function PlanningSettings() {
  const { plant } = useShell();
  const { search, pathname } = useLocation();
  const examples = useContext(ExamplePlant);
  const board = planningLinks.settings.boardFields({ plant }).href;
  const fields = pathname.replace(/\/$/, '') === board;
  const { preview } = fields ? boardFieldsSearch(search) : planningRulesSearch(search);
  if (!Object.hasOwn(search, 'preview') || (examples && preview)) return <Outlet />;
  const href = fields ? board : planningLinks.settings.rules({ plant }).href;
  return (
    <PageFrame title="Preview unavailable">
      <p>
        This link cannot show example settings at this plant. Changes on the live page affect the
        plant.
      </p>
      <Link
        to={href}
        search={{}}
        className="inline-flex min-h-(--nm-target-min) items-center text-link underline"
      >
        Open live {fields ? 'Board fields' : 'Planning rules'}
      </Link>
    </PageFrame>
  );
}

/**
 * The planning module's settings routes under the shell's /$plant/settings route (ADR 0066, #876):
 * the planning rules at /plant-a/settings/planning (plan 06; #766) and the board fields (#762), on
 * the plant settings API. Only the demo plants can preview fixture states through the URL.
 */
export function planningSettingsRoutes(settingsRoute: SettingsRoute) {
  const planningRoute = createRoute({
    getParentRoute: () => settingsRoute,
    path: linkEntry(planningLinks.settings).path,
    component: PlanningSettings,
  });
  const planningRulesRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: '/',
    validateSearch: planningRulesSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'PlanningRulesScreen'),
  });
  const boardFieldsRoute = createRoute({
    getParentRoute: () => planningRoute,
    path: linkEntry(planningLinks.settings.boardFields).path,
    validateSearch: boardFieldsSearch,
    component: lazyRouteComponent(() => import('./screens.ts'), 'BoardFieldsScreen'),
  });
  return planningRoute.addChildren([planningRulesRoute, boardFieldsRoute]);
}
