// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import {
  type Answers,
  companies,
  fakeApi,
  Refusal,
  renderShellAt,
  seedCompanies,
  viewer,
} from '../../settings-fixtures.tsx';

afterEach(cleanup);

// The slug matches the demo, but this plant was created independently.
const plant = 'acme/plant-a';
const orderId = '019a0000-0000-7000-8000-000000000002';

it('E06-S13 a matching seed ID without a server opt-in still uses plant data', async () => {
  const { fetch, seen } = fakeApi(
    {
      CoreCompanies: seedCompanies,
      CoreViewer: () => viewer(['planning.productionOrder:read'], []),
    },
    seedCompanies,
  );
  renderShellAt(planningLinks.board({ plant }).href, shellModules, { fetch, companyScoped: true });
  await waitFor(() =>
    expect(seen).toContainEqual(expect.objectContaining({ operationName: 'TimelineFrame', plant })),
  );
});

function open(href: string) {
  const access = viewer(['planning.productionOrder:read', 'planning.settings:manage'], []);
  const empty = {
    totalCount: 0,
    edges: [],
    pageInfo: { hasPreviousPage: false, hasNextPage: false },
  };
  const { fetch, seen } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    StockOrderAccess: () => access,
    EditableProductionOrder: () => ({
      ...access,
      planningProductionOrder: {
        id: orderId,
        number: 'PO-99',
        version: 3,
        priority: 2,
        deadlineDate: null,
        deadlineTime: null,
      },
      planningDeadlineRule: { value: 'startOfDay', source: 'default' },
    }),
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    PlantJobPage: () => ({
      machineCounts: [],
      articleCounts: [],
      statusCounts: [],
      planningJobOrders: empty,
    }),
    PlantProductionOrders: () => ({
      ...access,
      planningDeadlineRule: { value: 'startOfDay', source: 'default' },
      planningProductionOrderList: empty,
    }),
  });
  renderShellAt(href, shellModules, { fetch, companyScoped: true });
  return seen;
}

it.each([
  `${planningLinks.jobOrders({ plant }).href}?`,
  `${planningLinks.board({ plant }).href}?view=table&`,
])('E07-S08 keeps live statuses without an explicit source at %s', async (href) => {
  const seen = open(`${href}status=planned,active`);
  await waitFor(() =>
    expect(
      seen.find((request) => request.operationName === 'PlantJobPage')?.variables.statuses,
    ).toEqual(['planned', 'active']),
  );
});

it('E07-S08 keeps empty lists empty when navigating from jobs to production orders', async () => {
  open(planningLinks.jobOrders({ plant }).href);
  await screen.findByRole('heading', { name: 'No open job orders' });
  await userEvent.click(screen.getByRole('link', { name: 'Production orders' }));
  await screen.findByRole('heading', { name: 'No production orders yet' });
  expect(screen.queryByRole('table')).toBeNull();
});

it('E07-S08 a reader cannot create a stock order at this plant', async () => {
  const seen = open(planningLinks.orders.new({ plant }).href);
  await screen.findByText('You cannot create stock orders at this plant.');
  expect(screen.queryByRole('button', { name: 'Create order' })).toBeNull();
  expect(seen.map(({ operationName }) => operationName)).not.toContain('StockArticles');
});

it('E07-S08 a reader cannot change a production order deadline', async () => {
  open(planningLinks.orders.order.edit({ plant, orderId }).href);
  await screen.findByText('You cannot edit production orders at this plant.');
  expect(screen.queryByRole('button', { name: /Edit deadline/ })).toBeNull();
});

it.each([
  [planningLinks.board({ plant }).href, 'TimelineFrame'],
  [`${planningLinks.gantt({ plant }).href}?volume=pilot`, 'TimelineFrame'],
  [`${planningLinks.board({ plant }).href}?view=table`, 'PlantJobAccess'],
  [planningLinks.jobOrders({ plant }).href, 'PlantJobAccess'],
  [planningLinks.orders({ plant }).href, 'PlantProductionOrders'],
  [planningLinks.orders.order({ plant, orderId }).href, 'PlantOrderDetails'],
])('E07-S08 reads the current plant when opening %s', async (href, operationName) => {
  const seen = open(href);
  await waitFor(() =>
    expect(seen).toContainEqual(expect.objectContaining({ operationName, plant })),
  );
});

it.each([
  [planningLinks.settings.rules({ plant }).href, 'Planning rules'],
  [planningLinks.settings.boardFields({ plant }).href, 'Board fields'],
])(
  'E07-S08 opening a preview at %s requires a separate choice to edit live settings',
  async (href, page) => {
    const seen = open(`${href}?preview=g1`);
    const link = await screen.findByRole('link', { name: `Open live ${page}` });
    expect(link.getAttribute('href')).toBe(href);
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(seen.map(({ operationName }) => operationName)).not.toContain('PlanningSettings');
    expect(seen.map(({ operationName }) => operationName)).not.toContain('PlanningSaveSettings');
    await userEvent.click(link);
    await waitFor(() =>
      expect(seen).toContainEqual(
        expect.objectContaining({ operationName: 'PlanningSettings', plant }),
      ),
    );
  },
);

const customerPages = [
  planningLinks.customerOrders({ plant }).href,
  planningLinks.customerOrders.new({ plant }).href,
  planningLinks.customerOrders.customerOrder({ plant, customerOrderId: orderId }).href,
];
it.each(customerPages)('E07-S02 blocks direct access without order read at %s', async (href) => {
  const seen = open(href);
  await screen.findByText('You cannot read customer orders at this plant.');
  expect(screen.queryByRole('link', { name: 'Customer orders' })).toBeNull();
  expect(seen.filter((r) => r.operationName.startsWith('PlanningCustomer'))).toEqual([]);
});
it.each(customerPages)(
  'E07-S02 requires explicit navigation from a preview of %s',
  async (href) => {
    const seen = open(`${href}?preview=unknown`);
    const link = await screen.findByRole('link', { name: 'Open live customer orders' });
    expect(link.getAttribute('href')).toBe(planningLinks.customerOrders({ plant }).href);
    expect(seen.filter((r) => r.operationName.startsWith('PlanningCustomer'))).toEqual([]);
  },
);
it('E07-S02 opens saved company headers without lines for a reader', async () => {
  const { fetch } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(['planning.customerOrder:read'], []),
    PlanningCustomerOrders: () => ({
      planningCustomerOrders: {
        totalCount: 1,
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [
          {
            node: {
              id: orderId,
              number: 'CO-715',
              customerOwnNumber: 'North',
              customerId: orderId,
              version: 1,
            },
          },
        ],
      },
    }),
  });
  renderShellAt(customerPages[0] ?? '', shellModules, { fetch, companyScoped: true });
  const order = await screen.findByRole('link', { name: 'CO-715' });
  expect(order.getAttribute('href')).toBe(customerPages[2]);
  expect(screen.queryByRole('link', { name: 'New customer order' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Customer orders' })).toBeTruthy();
});

const stock = planningLinks.stock({ plant }).href;
const stockReads = ['planning.stock:read', 'core.article:read', 'core.warehouse:read'];
function openStock(href: string, permissions = stockReads, answers: Answers = {}) {
  const access = () => viewer(permissions, []);
  const { fetch, seen } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: access,
    StockAccess: access,
    StockWarehouses: () => ({
      coreWarehouses: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
    }),
    ...answers,
  });
  renderShellAt(href, shellModules, { fetch, companyScoped: true });
  return seen;
}

const warehouseId = '019a0000-0000-7000-8000-000000000003';
const detail = `${planningLinks.stock.article({ plant, articleId: orderId }).href}?warehouseId=${warehouseId}`;
const warehouse = { id: warehouseId, code: 'A', name: 'Stores', archivedAt: null };
const pageInfo = { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null };
const item = {
  articleId: orderId,
  warehouseId,
  articleName: 'Axle',
  articleCode: 'A-1',
  quantity: null,
  stockUnit: 'PIECE',
  countedAt: null,
  version: 0,
};
const stockData = {
  StockWarehouses: () => ({
    coreWarehouses: { edges: [{ node: warehouse }], pageInfo },
    coreWarehouse: warehouse,
  }),
  PlanningManualStockItem: () => ({ planningManualStockItem: item }),
  PlanningStockCountHistory: () => ({
    planningStockCountHistory: { edges: [], totalCount: 0, pageInfo },
  }),
};
it('E06-S07 continues typing after the first debounced Stock search', async () => {
  openStock(stock, stockReads, {
    ...stockData,
    PlanningManualStock: ({ search }) => ({
      planningManualStock: {
        edges: [{ node: { ...item, articleName: `Result for ${search || 'all'}` } }],
        totalCount: 1,
        pageInfo,
      },
    }),
  });
  const user = userEvent.setup();
  await screen.findByText('Result for all');
  await user.type(screen.getByRole('searchbox', { name: 'Search articles' }), 'ax');
  await screen.findByText('Result for ax');
  await user.keyboard('le');
  await screen.findByText('Result for axle');
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search articles' }));
});
it('E06-S07 restores the article search and page from detail and resets paging on warehouse change', async () => {
  const second = '019a0000-0000-7000-8000-000000000004';
  const stores = { ...warehouse, id: second, code: 'B', name: 'Assembly' };
  const seen = openStock(`${stock}?q=ax`, stockReads, {
    ...stockData,
    StockWarehouses: ({ id }) => ({
      coreWarehouses: { edges: [{ node: warehouse }, { node: stores }], pageInfo },
      coreWarehouse: id === second ? stores : warehouse,
    }),
    PlanningManualStock: ({ after, warehouseId }) => ({
      planningManualStock: {
        totalCount: 2,
        edges: [
          { node: after ? item : { ...item, articleCode: warehouseId === second ? 'B-1' : 'A-0' } },
        ],
        pageInfo: {
          ...pageInfo,
          hasNextPage: !after,
          endCursor: 'next',
          hasPreviousPage: !!after,
          startCursor: 'previous',
        },
      },
    }),
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Next articles' }));
  await screen.findByRole('link', { name: /A-1/ });
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Previous articles' })),
  );
  await userEvent.click(await screen.findByRole('link', { name: /A-1/ }));
  await userEvent.click(await screen.findByRole('link', { name: 'Back to Stock' }));
  await screen.findByText('A-1');
  const last = () =>
    seen.filter((r) => r.operationName === 'PlanningManualStock').at(-1)?.variables;
  expect(last()).toMatchObject({ warehouseId, search: 'ax', after: 'next' });
  await userEvent.selectOptions(screen.getByLabelText('Warehouse'), second);
  await screen.findByText('B-1');
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Warehouse')));
  expect(last()).toMatchObject({ warehouseId: second, after: null, before: null });
});
it('E06-S07 announces a history failure without hiding the stock item', async () => {
  openStock(detail, stockReads, {
    ...stockData,
    PlanningStockCountHistory: () => new Refusal({ message: 'Unavailable', extensions: {} }),
  });
  await screen.findByRole('button', { name: 'Retry history' });
  screen.getByText('No count recorded in pcs.');
  await waitFor(() =>
    expect(document.getElementById('announcer-polite')?.textContent ?? '').toContain(
      'Could not load count history.',
    ),
  );
});
it('E06-S07 keeps a stock reader out of counts and order data on direct links', async () => {
  const seen = openStock(detail, stockReads, stockData);
  await screen.findByText('No counts yet');
  expect(screen.queryByRole('button', { name: 'Record count' })).toBeNull();
  expect(seen.map((r) => r.operationName)).not.toContain('PlanningStockRequirements');
});
it('E06-S07 separates requirements with unknown units and unconfirmed times from counted stock', async () => {
  const line = {
    orderId,
    orderNumber: 'PO-123',
    operationNumber: 'PO-123.10',
    quantity: '1234.000001',
    stockUnit: null,
    requiredAt: null,
  };
  openStock(detail, [...stockReads, 'planning.productionOrder:read'], {
    ...stockData,
    PlanningStockRequirements: () => ({
      planningStockRequirements: {
        pageInfo,
        totalCount: 2,
        edges: [
          { node: { ...line, id: 'a' } },
          {
            node: {
              ...line,
              id: 'b',
              quantity: '0.000001',
              stockUnit: 'METRE',
              requiredAt: '2027-01-03T11:00:00Z',
            },
          },
        ],
      },
    }),
  });
  await screen.findByText('1 234,000001 (unit unknown)');
  expect(screen.getByText('0,000001 m (different unit)')).toBeTruthy();
  expect(screen.getByText('Time unconfirmed')).toBeTruthy();
  expect(screen.getByText('Unknown')).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'PO-123' })[0]?.getAttribute('href')).toBe(
    `${planningLinks.orders.order({ plant, orderId }).href}?source=plant`,
  );
});
it('E06-S07 flags only a matching-unit requirement above the last count at six decimal places', async () => {
  const count = '999999999999.000001';
  const above = '999999999999.000002';
  const line = (id: string, quantity: string, stockUnit: string | null) => ({
    node: {
      id,
      orderId,
      orderNumber: 'PO-123',
      operationNumber: `PO-123.${id}`,
      quantity,
      stockUnit,
      requiredAt: null,
    },
  });
  openStock(detail, [...stockReads, 'planning.productionOrder:read'], {
    ...stockData,
    PlanningManualStockItem: () => ({
      planningManualStockItem: {
        ...item,
        quantity: count,
        version: 1,
        countedAt: '2027-01-03T11:00:00Z',
      },
    }),
    PlanningStockRequirements: () => ({
      planningStockRequirements: {
        pageInfo,
        totalCount: 4,
        edges: [
          line('10', above, 'PIECE'),
          line('20', count, 'PIECE'),
          line('30', above, 'METRE'),
          line('40', above, null),
        ],
      },
    }),
  });
  const warning = await screen.findByText('Above last count');
  expect(warning.closest('tr')?.textContent).toContain('PO-123.10');
});
it('E06-S07 never substitutes the first warehouse for an unavailable direct link', async () => {
  const seen = openStock(detail, [...stockReads, 'planning.stock:count'], {
    ...stockData,
    StockWarehouses: () => ({
      coreWarehouses: { edges: [{ node: { ...warehouse, id: orderId } }], pageInfo },
      coreWarehouse: null,
    }),
  });
  await screen.findByRole('heading', { name: 'Warehouse unavailable' });
  expect(seen.map((r) => r.operationName)).not.toContain('PlanningManualStockItem');
  expect(screen.queryByRole('button', { name: 'Record count' })).toBeNull();
});
it('E06-S07 checks the exact submitted quantity and reloads a conflict without replaying it', async () => {
  let changed = false;
  const seen = openStock(detail, [...stockReads, 'planning.stock:count'], {
    ...stockData,
    PlanningManualStockItem: () => ({
      planningManualStockItem: changed
        ? { ...item, version: 1, quantity: '0.000000', countedAt: '2027-01-01T12:00:00Z' }
        : item,
    }),
    PlanningRecordStockCount: () => {
      changed = true;
      return new Refusal({
        message: 'Conflict',
        extensions: { errorCode: 'core.version_conflict', code: 'CONFLICT' },
      });
    },
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Record count' }));
  await userEvent.type(screen.getByLabelText('Quantity'), '999999999999,999999');
  await userEvent.type(screen.getByLabelText('Reason'), 'Audit');
  await userEvent.click(screen.getByRole('button', { name: 'Save count' }));
  await screen.findByText(/The count or unit changed/);
  await waitFor(() =>
    expect(document.getElementById('announcer-assertive')?.textContent).toContain(
      'The count or unit changed.',
    ),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Record count' }));
  await screen.findByRole('button', { name: 'Reload stock' });
  expect(screen.queryByRole('button', { name: 'Save count' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Reload stock' }));
  await screen.findByText('0 pcs');
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Record count' })),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Record count' }));
  await screen.findByRole('button', { name: 'Save count' });
  expect(
    seen.filter((r) => r.operationName === 'PlanningRecordStockCount').map((r) => r.variables),
  ).toEqual([
    {
      input: {
        warehouseId,
        articleId: orderId,
        quantity: '999999999999.999999',
        stockUnit: 'PIECE',
        expectedVersion: 0,
        reason: 'Audit',
      },
    },
  ]);
});

it('E06-S07 keeps the opening decimal separator when a reconnect changes the plant format', async () => {
  const access = () => viewer([...stockReads, 'planning.stock:count'], []);
  const { fetch, seen } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: access,
    StockAccess: access,
    ...stockData,
    PlanningManualStockItem: () => ({
      planningManualStockItem: {
        ...item,
        version: 1,
        quantity: '1234.500000',
        countedAt: '2027-01-03T11:00:00Z',
      },
    }),
    PlanningRecordStockCount: () =>
      new Refusal({ message: 'Conflict', extensions: { errorCode: 'core.version_conflict' } }),
  });
  let changed = false;
  renderShellAt(detail, shellModules, {
    companyScoped: true,
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      if (!changed || !String(url).includes('/web/modules?')) return response;
      const data = await response.json();
      data.plant.presentation.numberFormat = 'commaPoint';
      return Response.json(data);
    },
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Record count' }));
  await user.type(screen.getByLabelText('Quantity'), '1,234');
  changed = true;
  window.dispatchEvent(new Event('online'));
  await screen.findByText('1,234.5 pcs');
  await user.type(screen.getByLabelText('Reason'), 'Audit');
  await user.click(screen.getByRole('button', { name: 'Save count' }));
  await screen.findByText(/The count or unit changed/);
  expect(
    seen.find((r) => r.operationName === 'PlanningRecordStockCount')?.variables.input,
  ).toMatchObject({ quantity: '1.234', expectedVersion: 1 });
});

it.each(stockReads)(
  'E06-S07 gates navigation and direct stock reads without %s',
  async (missing) => {
    const seen = openStock(
      stock,
      stockReads.filter((p) => p !== missing),
    );
    await screen.findByRole('heading', { name: 'No access to Stock' });
    expect(screen.queryByRole('link', { name: 'Stock' })).toBeNull();
    expect(seen.map((r) => r.operationName)).not.toContain('StockWarehouses');
  },
);

it.each([
  `${stock}?preview=g1`,
  `${planningLinks.stock.article({ plant, articleId: orderId }).href}?preview=bad&source=plant`,
])('E06-S07 requires a choice to leave a preview at %s', async (href) => {
  const seen = openStock(href);
  const live = await screen.findByRole('link', { name: 'Open live Stock' });
  expect(seen.map((r) => r.operationName)).not.toContain('StockWarehouses');
  await userEvent.click(live);
  await screen.findByRole('heading', { name: 'No warehouses at this plant' });
  expect(screen.getByRole('link', { name: 'Stock' })).toBeTruthy();
});
