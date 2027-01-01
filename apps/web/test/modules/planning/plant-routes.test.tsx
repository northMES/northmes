// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import {
  companies,
  fakeApi,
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
it.each([
  planningLinks.stock({ plant }).href,
  planningLinks.stock.article({ plant, articleId: 'example' }).href,
])('E07-S08 keeps example records and forms out of %s', async (href) => {
  open(href);
  expect(await screen.findByText('This page is available only in the demo plants.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Stock' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Customer orders' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Production orders' })).toBeTruthy();
});
