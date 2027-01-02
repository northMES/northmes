// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { MockLink } from '@apollo/client/testing';
import { MockedProvider } from '@apollo/client/testing/react';
import type { Presentation } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { ShellProvider } from '@northmes/web-sdk';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PlanningBoard } from '../../../src/modules/planning/screens/release-orders/board.graphql.ts';
import { PlanningCreateProductionOrder } from '../../../src/modules/planning/screens/release-orders/create-stock-order.graphql.ts';
import {
  ReleaseOrdersScreen,
  StockOrderEntry,
} from '../../../src/modules/planning/screens/release-orders/index.ts';
import { PendingStockOrder } from '../../../src/modules/planning/screens/release-orders/pending-stock-order.graphql.ts';
import { PlanningReleaseProductionOrder } from '../../../src/modules/planning/screens/release-orders/release.graphql.ts';
import { PlanningSetProductionOrderDeadline } from '../../../src/modules/planning/screens/release-orders/set-deadline.graphql.ts';
import { StockArticles } from '../../../src/modules/planning/screens/release-orders/stock-articles.graphql.ts';
import { shellModules } from '../../../src/modules.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
import { DataLanguageProvider } from '../../../src/ui/lib/data-language.ts';
import { PlantFormatsPending } from '../../../src/ui/lib/plant-formats-pending.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

/** A fictional order of the board's query, with the article the core module resolves. */
function order(
  number: string,
  quantity: string,
  status: string,
  article: { readonly code: string; readonly name: string } | null,
  version = 1,
) {
  return {
    __typename: 'ProductionOrder',
    id: `order-${number}`,
    number,
    quantity,
    stockUnit: null as string | null,
    deadlineDate: null as string | null,
    deadlineTime: null as string | null,
    status,
    routingSnapshotStatus: status === 'planned' ? 'pending' : 'recorded',
    version,
    article: article && { __typename: 'Article', id: `article-${number}`, ...article },
  };
}

const bracket = { code: 'BR-40', name: 'Bracket 40 mm' };
const hingePin = { code: 'HP-12', name: 'Hinge pin' };

it('E08 inspects a release order in plant formats and returns focus to its article', async () => {
  renderWithFormats(
    [
      boardQuery(order('7101', '500', 'planned', bracket), {
        ...order('7102', '1234.500001', 'released', hingePin),
        stockUnit: 'PIECE',
        deadlineDate: '2027-01-15',
        deadlineTime: '14:05',
      }),
    ],
    { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'pointComma' },
  );
  const summary = await screen.findByRole('region', { name: 'Selected order' });
  expect(summary.textContent).toContain('Bracket 40 mm');
  const inspect = screen.getByRole('button', { name: /Inspect order 7102/ });
  await userEvent.click(inspect);
  expect(summary.textContent).toContain('Hinge pin');
  expect(within(summary).getByText('Hinge pin').lang).toBe('en');
  expect(within(summary).getByText('7102')).toBeTruthy();
  expect(within(summary).getByText('Released')).toBeTruthy();
  expect(within(summary).getByRole('link', { name: 'Open order' }).getAttribute('href')).toBe(
    '/pyr/planning/orders/order-7102?source=plant',
  );
  expect(summary.textContent).toContain('HP-12');
  expect(summary.textContent).toContain('1.234,500001 pcs');
  expect(summary.textContent).toContain('15.01.2027 2:05 pm');
  expect(summary.contains(document.activeElement)).toBe(true);
  await userEvent.click(within(summary).getByRole('button', { name: 'Back to list' }));
  expect(document.activeElement).toBe(inspect);
  await userEvent.click(screen.getByRole('button', { name: 'Hide details' }));
  expect(screen.queryByRole('region', { name: 'Selected order' })).toBeNull();
  await userEvent.click(inspect);
  expect(screen.getByRole('region', { name: 'Selected order' }).textContent).toContain('HP-12');
});

function connection(
  orders: ReturnType<typeof order>[],
  totalCount = orders.length,
  endCursor: string | null = null,
  startCursor: string | null = null,
) {
  return {
    edges: orders.map((node) => ({ node })),
    totalCount,
    pageInfo: { hasNextPage: !!endCursor, endCursor, hasPreviousPage: !!startCursor, startCursor },
  };
}

function boardQuery(...orders: ReturnType<typeof order>[]) {
  return pageQuery(connection(orders));
}

function pageQuery(
  page: ReturnType<typeof connection>,
  variables = {},
  plantPermissions = ['planning.productionOrder:release'],
  rule = 'endOfShift',
): MockLink.MockedResponse {
  return {
    request: { query: PlanningBoard, variables },
    result: {
      data: {
        coreViewer: {
          userId: 'planner',
          plants: [{ plantId: 'plant' }],
          __typename: 'Viewer',
          plantPermissions,
        },
        planningDeadlineRule: {
          __typename: 'PlanningDeadlineRule',
          value: rule,
          source: 'company',
        },
        planningProductionOrderList: page,
      },
    },
  };
}

/** The release of the order with `id` at version 1, answered with `result`. */
function releaseOf(id: string, result: MockLink.MockedResponse['result']): MockLink.MockedResponse {
  return {
    request: {
      query: PlanningReleaseProductionOrder,
      variables: { input: { id, expectedVersion: 1 } },
    },
    result,
  };
}

/** Renders the board screen with a MockedProvider that answers `mocks`, each once. */
function renderBoard(mocks: MockLink.MockedResponse[], search = '') {
  return renderWithFormats(mocks, undefined, false, search).router;
}

function renderWithFormats(
  mocks: MockLink.MockedResponse[],
  initial?: Presentation,
  pending = false,
  search = '',
  component = ReleaseOrdersScreen,
) {
  const router = createRouter({
    routeTree: createRootRoute({ component }),
    history: createMemoryHistory({ initialEntries: [`/${search}`] }),
  });
  const tree = (presentation?: Presentation, loading = false) => (
    <MockedProvider mocks={mocks}>
      <ShellProvider
        value={{
          plant: 'pyr',
          timeZone: 'Europe/Stockholm',
          ...(presentation && { presentation }),
        }}
      >
        <PlantFormatsPending.Provider value={loading}>
          <DataLanguageProvider value="en">
            <RouterProvider router={router} />
          </DataLanguageProvider>
        </PlantFormatsPending.Provider>
      </ShellProvider>
    </MockedProvider>
  );
  const view = render(tree(initial, pending));
  return {
    router,
    refresh: (presentation?: Presentation, loading = false) =>
      view.rerender(tree(presentation, loading)),
  };
}

/** The table row of the order with this number, once the orders have loaded. */
async function rowOf(number: string): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: 'Production orders' });
  const cell = await within(table).findByRole('cell', { name: number });
  const row = cell.closest('tr');
  if (row === null) throw new Error(`No row holds order ${number}`);
  return row;
}

/** The cell of a row under the column header with this name. */
function cellOf(row: HTMLElement, header: string): HTMLElement {
  const table = row.closest('table');
  if (table === null) throw new Error('The row is not in a table');
  const headers = within(table).getAllByRole('columnheader');
  const index = headers.findIndex((cell) => cell.textContent === header);
  const cell = within(row).getAllByRole('cell')[index];
  if (index < 0 || cell === undefined) throw new Error(`No ${header} cell`);
  return cell;
}

const spoken = () => document.getElementById(politeRegionId)?.textContent;
const stockPermissions = [
  'core.article:read',
  'core.routing:read',
  'planning.productionOrder:create',
];

function releaseShell(search: Record<string, string>) {
  const permissions = [...stockPermissions, 'planning.productionOrder:release'];
  const shell = {
    CoreCompanies: companies,
    CoreViewer: () => viewer(permissions, [], { firstPlant: permissions }),
  };
  const first = fakeApi({
    ...shell,
    PlanningBoard: () => ({
      ...viewer(permissions, [], { firstPlant: permissions }),
      planningDeadlineRule: { value: 'endOfShift', source: 'company' },
      planningProductionOrderList: connection(
        [order('PO-A', '1', 'planned', bracket)],
        26,
        null,
        'start',
      ),
    }),
  });
  const second = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer([], [], { secondPlant: [] }),
  });
  const router = renderShellAt(
    planningLinks.release({ plant: 'plant-a' }, search).href,
    shellModules,
    {
      fetch: (url, init) =>
        (new Headers(init?.headers).get('x-northmes-plant') === 'plant-b' ? second : first).fetch(
          url,
          init,
        ),
    },
  );
  return { first, second, router };
}

describe('ReleaseOrdersScreen', () => {
  const formats: Presentation = {
    dateFormat: 'dmyDot',
    hourCycle: 'h12',
    numberFormat: 'pointComma',
  };

  it('blocks deadline editing until the plant resolves its default formats', async () => {
    const item = order('7108', '5', 'planned', bracket);
    const { refresh } = renderWithFormats(
      [pageQuery(connection([item]), {}, ['planning.productionOrder:update'])],
      undefined,
      true,
    );
    const edit = within(await rowOf('7108')).getByRole('button', { name: /Edit deadline/ });
    expect(edit.hasAttribute('disabled')).toBe(true);
    refresh();
    await userEvent.click(edit);
    expect(screen.getByRole('dialog').textContent).toContain('YYYY-MM-DD');
  });

  it('keeps the original deadline format across reconnect and saves Stockholm overlap wall time', async () => {
    const user = userEvent.setup();
    const item = {
      ...order('7107', '1234', 'planned', bracket),
      deadlineDate: '2026-10-24',
      deadlineTime: '14:05',
    };
    const input = {
      id: item.id,
      expectedVersion: 1,
      deadlineDate: '2026-10-25',
      deadlineTime: '02:30',
    };
    const { refresh } = renderWithFormats(
      [
        pageQuery(connection([item]), {}, ['planning.productionOrder:update']),
        {
          request: { query: PlanningSetProductionOrderDeadline, variables: { input } },
          result: {
            data: { planningSetProductionOrderDeadline: { ...item, ...input, version: 2 } },
          },
        },
      ],
      formats,
    );
    const row = await rowOf('7107');
    const edit = within(row).getByRole('button', { name: /Edit deadline/ });
    await user.click(edit);
    const date = screen.getByLabelText(/Deadline date/);
    const clock = screen.getByLabelText(/Deadline time/);
    expect(screen.getByDisplayValue('24.10.2026')).toBe(date);
    expect(screen.getByDisplayValue('2:05 pm')).toBe(clock);
    await user.clear(date);
    await user.type(date, '31.02.2026');
    const save = screen.getByRole('button', { name: 'Save deadline' });
    await user.click(save);
    const message = 'Enter a valid date as DD.MM.YYYY.';
    expect(within(screen.getByRole('dialog')).getByText(message)).toBeDefined();
    await waitFor(() => expect(spoken()).toBe(message));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull();
    await user.clear(date);
    await user.type(date, '25.10.2026');
    await user.clear(clock);
    await user.type(clock, '2:30 am');
    refresh();
    await within(row).findByText('2026-10-24 14:05');
    expect(screen.getByDisplayValue('25.10.2026')).toBe(date);
    expect(screen.getByDisplayValue('2:30 am')).toBe(clock);
    await user.click(save);
    expect(await within(row).findByText('2026-10-25 02:30')).toBeTruthy();
  });

  it('E06-S13 keeps 03/04 as 3 April when the plant switches to month first during editing', async () => {
    const user = userEvent.setup();
    const item = {
      ...order('7109', '1', 'planned', bracket),
      deadlineDate: '2026-02-01',
      deadlineTime: '14:05',
    };
    const input = {
      id: item.id,
      expectedVersion: 1,
      deadlineDate: '2026-04-03',
      deadlineTime: '14:05',
    };
    const { refresh } = renderWithFormats(
      [
        pageQuery(connection([item]), {}, ['planning.productionOrder:update']),
        {
          request: { query: PlanningSetProductionOrderDeadline, variables: { input } },
          result: {
            data: { planningSetProductionOrderDeadline: { ...item, ...input, version: 2 } },
          },
        },
      ],
      { ...formats, dateFormat: 'dmySlash' },
    );
    const row = await rowOf('7109');
    await user.click(within(row).getByRole('button', { name: /Edit deadline/ }));
    const date = screen.getByLabelText(/Deadline date/);
    await user.clear(date);
    await user.type(date, '03/04/2026');
    refresh({ ...formats, dateFormat: 'mdySlash' });
    await within(row).findByText('02/01/2026 2:05 pm');
    await user.click(screen.getByRole('button', { name: 'Save deadline' }));
    await within(row).findByText('04/03/2026 2:05 pm');
  });

  it('uses the plant clock for inherited midnight and the plant separators for quantities', async () => {
    const item = {
      ...order('7106', '1234.500000', 'planned', bracket),
      stockUnit: 'METRE',
      deadlineDate: '2026-10-25',
    };
    const mock = pageQuery(connection([item]), {}, [], 'startOfDay');
    renderWithFormats([mock], formats);
    const row = await rowOf('7106');
    expect(cellOf(row, 'Deadline').textContent).toBe('25.10.2026 Start of day, 12:00 am (company)');
    expect(cellOf(row, 'Quantity').textContent).toBe('1.234,5 m');
  });

  it('#1226 keeps the order search label associated when the field contains a number', async () => {
    renderBoard([pageQuery(connection([]), { search: '1001' })], '?q=1001');
    const search = await screen.findByRole('searchbox', { name: 'Search by order number' });
    expect(search).toBe(screen.getByDisplayValue('1001'));
    const label = screen.getByText('Search by order number', { selector: 'label' });
    expect(label.getAttribute('for')).toBe(search.id);
    await userEvent.click(label);
    expect(document.activeElement).toBe(search);
  });

  it('#1408 marks the previous summary busy and withholds its link during search', async () => {
    renderBoard(
      [
        pageQuery(connection([order('7101', '500', 'planned', bracket)]), { search: '7101' }),
        { request: { query: PlanningBoard, variables: {} }, delay: Infinity },
      ],
      '?q=7101',
    );
    const summary = await screen.findByRole('region', { name: 'Selected order' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true'));
    expect(summary.getAttribute('aria-busy')).toBe('true');
    expect(within(summary).queryByRole('link')).toBeNull();
    await waitFor(() => expect(spoken()).toBe('Showing previous results while orders load…'), {
      timeout: 2000,
    });
  });

  it('#1226 shows loading instead of an empty plant when clearing a search with no matches', async () => {
    const router = renderBoard(
      [
        pageQuery(connection([]), { search: 'missing' }),
        { request: { query: PlanningBoard, variables: {} }, delay: Infinity },
      ],
      '?q=missing',
    );
    await screen.findByRole('heading', { name: 'No matching production orders' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(screen.queryByRole('heading', { name: 'No production orders yet' })).toBeNull();
    const table = await screen.findByRole('table', { name: 'Production orders' });
    expect(table.getAttribute('aria-busy')).toBe('true');
  });

  it.each(['1e3', '9007199254740993', 'true', 'false', 'null', '[12]', '{"id":3}'])(
    '#1226 sends the exact order number %s from a shared release link',
    async (q) => {
      const { first, router } = releaseShell({ q });
      await rowOf('PO-A');
      expect(
        first.seen.find(({ operationName }) => operationName === 'PlanningBoard')?.variables,
      ).toEqual({ search: q });
      expect(screen.getByDisplayValue(q)).toBeTruthy();
      expect(new URLSearchParams(router.history.location.search).get('q')).toBe(q);
    },
  );

  it.each([false, true])(
    '#1226 removes old plant orders and actions while the other plant loads, pending recovery: %s',
    async (pending) => {
      const user = userEvent.setup();
      const key = `northmes.stock-order:${viewer([], []).coreViewer.userId}:firstPlant`;
      if (pending) sessionStorage.setItem(key, crypto.randomUUID());
      try {
        const { second } = releaseShell({ q: 'PO' });
        await rowOf('PO-A');
        await screen.findByRole('button', {
          name: pending ? 'Retry stock order' : 'New stock order',
        });
        expect(screen.getByRole('button', { name: 'Release order PO-A' })).toBeTruthy();
        await user.click(screen.getByRole('button', { name: /switch plant$/ }));
        await user.click(await screen.findByRole('menuitem', { name: 'Plant B' }));
        await waitFor(() =>
          expect(second.seen.some(({ operationName }) => operationName === 'PlanningBoard')).toBe(
            true,
          ),
        );
        expect(screen.queryByRole('cell', { name: 'PO-A' })).toBeNull();
        expect(
          screen.queryByRole('button', {
            name: /New stock order|Retry stock order|Release order PO-A/,
          }),
        ).toBeNull();
        expect(second.seen.some(({ operationName }) => operationName === 'PendingStockOrder')).toBe(
          false,
        );
      } finally {
        sessionStorage.removeItem(key);
      }
    },
  );

  it.each(['after', 'before'])(
    '#1226 switches plants without the release page or %s cursor',
    async (cursor) => {
      const user = userEvent.setup();
      const { second, router } = releaseShell({ q: 'PO', page: '2', [cursor]: 'old' });
      await rowOf('PO-A');
      await user.click(screen.getByRole('button', { name: /switch plant$/ }));
      await user.click(await screen.findByRole('menuitem', { name: 'Plant B' }));
      await waitFor(() =>
        expect(
          second.seen.find(({ operationName }) => operationName === 'PlanningBoard')?.variables,
        ).toEqual({ search: 'PO' }),
      );
      expect(router.state.location.search).toEqual({ q: 'PO' });
    },
  );

  it('#1190 announces the same count again when another search completes', async () => {
    const user = userEvent.setup();
    renderBoard(
      [
        pageQuery(connection([]), { search: 'missing' }),
        pageQuery(connection([]), { search: 'missing2' }),
      ],
      '?q=missing',
    );
    const message = '0 matching production orders. Page 1.';
    await screen.findByRole('heading', { name: 'No matching production orders' });
    await waitFor(() => expect(spoken()).toBe(message));
    expect(screen.getAllByText(message)).toHaveLength(1);
    await user.type(screen.getByLabelText('Search by order number'), '2');
    await waitFor(() => expect(spoken()).toBe(''));
    await waitFor(() => expect(spoken()).toBe(message));
  });

  it('recovers a valid cursor paired with a page beyond the matching orders', async () => {
    const router = renderBoard(
      [
        pageQuery(connection([order('PO-26', '1', 'planned', bracket)], 26, null, 'start26'), {
          search: 'PO',
          after: 'end25',
        }),
        pageQuery(connection([order('PO-1', '1', 'planned', bracket)]), { search: 'PO' }),
      ],
      '?q=PO&page=99&after=end25',
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Go to the first page' }));
    await rowOf('PO-1');
    expect(router.state.location.search).toEqual({ q: 'PO' });
  });

  it.each(['rejected', 'empty'])(
    '#1190 returns from a %s cursor to the first matching page',
    async (outcome) => {
      const variables = { search: 'PO', after: 'old' };
      const router = renderBoard(
        [
          outcome === 'empty'
            ? pageQuery(connection([], 1), variables)
            : {
                request: { query: PlanningBoard, variables },
                result: {
                  errors: [
                    {
                      message: 'Invalid cursor',
                      extensions: { errorCode: 'core.list.invalid_cursor' },
                    },
                  ],
                },
              },
          pageQuery(connection([order('PO-1', '1', 'planned', bracket)]), { search: 'PO' }),
        ],
        '?q=PO&page=2&after=old',
      );
      await userEvent.click(await screen.findByRole('button', { name: 'Go to the first page' }));
      await rowOf('PO-1');
      expect(router.state.location.search).toEqual({ q: 'PO' });
      expect(document.activeElement).toBe(screen.getByLabelText('Search by order number'));
    },
  );

  it('#1190 pages backward and forward from a shared order search without a cursor stack', async () => {
    const third = connection([order('1001-51', '1', 'planned', bracket)], 51, null, 'start51');
    const second = connection([order('1001-26', '1', 'planned', bracket)], 51, 'end50', 'start26');
    const router = renderBoard(
      [
        pageQuery(third, { search: '1001', after: 'end50' }),
        pageQuery(second, { search: '1001', last: 25, before: 'start51' }),
        pageQuery(third, { search: '1001', after: 'end50' }),
      ],
      '?source=plant&q=1001&page=3&after=end50',
    );
    await rowOf('1001-51');
    expect(screen.getByDisplayValue('1001')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await rowOf('1001-26');
    await waitFor(() => expect(spoken()).toBe('51 matching production orders. Page 2.'));
    expect(router.state.location.search).toEqual({
      source: 'plant',
      q: '1001',
      page: 2,
      before: 'start51',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await rowOf('1001-51');
    expect(router.state.location.search).toEqual({
      source: 'plant',
      q: '1001',
      page: 3,
      after: 'end50',
    });
  });

  it('#77 shows the server count, follows the cursor and starts a new search on page one', async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 25 }, (_, i) => order(`A-${i}`, '1', 'planned', bracket));
    const last = order('Z', '1', 'planned', bracket);
    const router = renderBoard([
      pageQuery(connection(rows, 26, 'next')),
      pageQuery(connection([last], 26, null, 'start'), { after: 'next' }),
      pageQuery(connection([]), { search: 'missing' }),
    ]);
    await screen.findByText('Rows 1 to 25 of 26');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await rowOf('Z');
    expect(screen.getByText('Rows 26 to 26 of 26')).toBeTruthy();
    await user.type(screen.getByLabelText('Search by order number'), 'missing');
    await screen.findByRole('heading', { name: 'No matching production orders' });
    expect(router.state.location.search).toEqual({ q: 'missing' });
    expect(document.activeElement).toBe(screen.getByLabelText('Search by order number'));
  });
  it('links to both plant timelines when only article access is denied', async () => {
    const plantPermissions = [
      'planning.productionOrder:read',
      'core.calendar:read',
      'core.equipment:read',
      'core.equipmentGroup:read',
    ];
    const api = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(plantPermissions, []),
    });
    renderShellAt(planningLinks.release({ plant: 'plant-a' }).href, shellModules, {
      fetch: async (url, init) => {
        if (!init?.body || JSON.parse(String(init.body)).operationName !== 'PlanningBoard')
          return api.fetch(url, init);
        return new Response(
          JSON.stringify({
            data: {
              coreViewer: {
                userId: 'reader',
                plants: [{ plantId: 'plant' }],
                __typename: 'Viewer',
                plantPermissions,
              },
              planningDeadlineRule: {
                __typename: 'PlanningDeadlineRule',
                value: 'endOfShift',
                source: 'company',
              },
              planningProductionOrderList: connection([
                order('7103', '5.000000', 'released', null),
              ]),
            },
            errors: [
              {
                message: 'Forbidden',
                path: ['planningProductionOrderList', 'edges', 0, 'node', 'article'],
                extensions: { errorCode: 'core.forbidden' },
              },
            ],
          }),
          { headers: { 'content-type': 'application/graphql-response+json' } },
        );
      },
    });
    await rowOf('7103');
    for (const name of ['Plant order Gantt', 'Plant planning board']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toContain('source=plant');
    }
  });

  it('asks for an original unit only when release reports an older stock order', async () => {
    const old = order('OLD', '4', 'planned', bracket);
    renderBoard([
      boardQuery(old),
      releaseOf(old.id, {
        errors: [
          {
            message: 'Verify the unit.',
            extensions: { errorCode: 'planning.production_order.stock_unit_unknown' },
          },
        ],
      }),
      {
        request: {
          query: PlanningReleaseProductionOrder,
          variables: { input: { id: old.id, expectedVersion: 1, verifiedStockUnit: 'PIECE' } },
        },
        result: {
          errors: [
            {
              message: 'Unit mismatch.',
              extensions: { errorCode: 'planning.production_order.stock_unit_changed' },
            },
          ],
        },
      },
      {
        request: {
          query: PlanningReleaseProductionOrder,
          variables: { input: { id: old.id, expectedVersion: 1, verifiedStockUnit: 'METRE' } },
        },
        result: {
          data: {
            planningReleaseProductionOrder: {
              ...old,
              status: 'released',
              stockUnit: 'METRE',
              version: 2,
              routingSnapshotStatus: 'recorded',
            },
          },
        },
      },
    ]);
    const row = await rowOf('OLD');
    const button = within(row).getByRole('button', { name: 'Release order OLD' });
    await userEvent.click(button);
    const select = await within(row).findByLabelText('Original stock unit');
    expect(button.hasAttribute('disabled')).toBe(true);
    await userEvent.selectOptions(select, 'PIECE');
    await userEvent.click(button);
    await within(row).findByText(/Unit mismatch/);
    expect(within(row).getByLabelText('Original stock unit')).toBe(select);
    expect((select as HTMLSelectElement).value).toBe('PIECE');
    await userEvent.selectOptions(select, 'METRE');
    await userEvent.click(button);
    await within(row).findByText('Released');
    expect(cellOf(row, 'Quantity').textContent).toBe('4 m');
  });
  it('ADR0023 shows the unit recorded on the production order even when the article is hidden', async () => {
    renderBoard([
      boardQuery({ ...order('SKU1', '12.500000', 'planned', null), stockUnit: 'METRE' }),
    ]);
    expect(cellOf(await rowOf('SKU1'), 'Quantity').textContent).toBe('12,5 m');
  });
  it('keeps orders readable without offering plant timelines to a reader without calendar access', async () => {
    const coreViewer = {
      userId: 'planner',
      plants: [{ plantId: 'plant' }],
      __typename: 'Viewer',
      plantPermissions: [
        'planning.productionOrder:read',
        'core.article:read',
        'core.equipment:read',
        'core.equipmentGroup:read',
      ],
    };
    renderBoard([
      {
        request: { query: PlanningBoard },
        result: {
          data: {
            coreViewer,
            planningDeadlineRule: {
              __typename: 'PlanningDeadlineRule',
              value: 'startOfDay',
              source: 'default',
            },
            planningProductionOrderList: connection([order('7105', '40', 'planned', bracket)]),
          },
        },
      },
    ]);
    expect(await rowOf('7105')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plant job orders' }).getAttribute('href')).toContain(
      'source=plant',
    );
    expect(screen.queryByRole('link', { name: /Plant (order Gantt|planning board)/ })).toBeNull();
  });

  it.each([
    ['other', 'plant'],
    ['planner', 'other'],
  ])('isolates pending creation from viewer %s at plant %s', async (userId, plantId) => {
    const key = 'northmes.stock-order:planner:plant';
    const id = crypto.randomUUID();
    sessionStorage.setItem(key, id);
    try {
      renderBoard([
        {
          request: { query: PlanningBoard },
          result: {
            data: {
              coreViewer: {
                userId,
                plants: [{ plantId }],
                plantPermissions: [
                  'core.article:read',
                  'core.routing:read',
                  'planning.productionOrder:create',
                ],
              },
              planningProductionOrderList: connection([
                { ...order('PO-42', '1', 'planned', bracket), id },
              ]),
            },
          },
        },
      ]);
      await screen.findByRole('button', { name: 'New stock order' });
      expect(sessionStorage.getItem(key)).toBe(id);
    } finally {
      sessionStorage.removeItem(key);
    }
  });
  it('ADR0023 shows the unit recorded on the production order even when the article is hidden', async () => {
    renderBoard([
      boardQuery({ ...order('SKU1', '12.500000', 'planned', null), stockUnit: 'METRE' }),
    ]);
    expect(cellOf(await rowOf('SKU1'), 'Quantity').textContent).toBe('12,5 m');
  });
  it('#1226 reads the recovered order even while an identical pre-creation list request is pending', async () => {
    const id = crypto.randomUUID();
    const planner = viewer(stockPermissions, [], { plant: stockPermissions });
    const key = `northmes.stock-order:${planner.coreViewer.userId}:plant`;
    const lookup = Promise.withResolvers<void>();
    const stale = Promise.withResolvers<void>();
    let unfilteredReads = 0;
    const api = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => planner,
      PendingStockOrder: () => ({ planningProductionOrder: { id, number: 'PO-99' } }),
      PlanningBoard: ({ search }) => ({
        ...planner,
        planningDeadlineRule: { value: 'endOfShift', source: 'company' },
        planningProductionOrderList: connection(
          search || unfilteredReads === 1
            ? []
            : [{ ...order('PO-99', '1', 'planned', bracket), id }],
        ),
      }),
    });
    sessionStorage.setItem(key, id);
    try {
      renderShellAt(
        planningLinks.release({ plant: 'plant-a' }, { q: 'missing' }).href,
        shellModules,
        {
          fetch: async (url, init) => {
            if (!init?.body) return api.fetch(url, init);
            const { operationName, variables } = JSON.parse(String(init?.body));
            if (operationName === 'PendingStockOrder') await lookup.promise;
            if (operationName === 'PlanningBoard' && !variables.search) {
              unfilteredReads++;
              const response = api.fetch(url, init);
              if (unfilteredReads === 1) await stale.promise;
              return response;
            }
            return api.fetch(url, init);
          },
        },
      );
      await screen.findByRole('button', { name: 'Retry stock order' });
      await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
      await waitFor(() => expect(unfilteredReads).toBe(1));
      lookup.resolve();
      await screen.findByRole('button', { name: 'Dismiss confirmation' });
      await waitFor(() => expect(unfilteredReads).toBe(2));
      await rowOf('PO-99');
    } finally {
      stale.resolve();
      lookup.resolve();
      sessionStorage.removeItem(key);
    }
  });

  it.each(['found', 'failed', 'refresh failed'])(
    '#1068 announces stock order recovery and keeps the result visible: %s',
    async (outcome) => {
      const key = 'northmes.stock-order:planner:plant';
      const id = crypto.randomUUID();
      sessionStorage.setItem(key, id);
      try {
        renderBoard([
          pageQuery(connection([]), {}, stockPermissions),
          {
            request: { query: PendingStockOrder, variables: { id } },
            ...(outcome !== 'failed'
              ? { result: { data: { planningProductionOrder: { id, number: 'PO-99' } } } }
              : { error: new Error('Offline') }),
          },
          ...(outcome === 'failed'
            ? []
            : outcome === 'refresh failed'
              ? [{ request: { query: PlanningBoard }, error: new Error('Offline') }]
              : [
                  pageQuery(
                    connection([{ ...order('PO-99', '1', 'planned', bracket), id }]),
                    {},
                    stockPermissions,
                  ),
                ]),
        ]);
        const message =
          outcome !== 'failed'
            ? 'Order PO-99 was created.'
            : 'Could not confirm creation. Retry with the original details.';
        await waitFor(() => expect(spoken()).toBe(message));
        const visible = screen.getByText(message, { selector: 'span,p' });
        expect(visible.closest('[role="alert"], [role="status"], [aria-live]')).toBeNull();
        if (outcome === 'found') await rowOf('PO-99');
        if (outcome === 'refresh failed') {
          await screen.findByRole('heading', { name: 'Could not load the production orders' });
          expect(
            screen.getByText('Order created. Reload to see it.', { selector: 'p' }),
          ).toBeTruthy();
        }
        if (outcome !== 'failed') {
          expect(visible.isConnected).toBe(true);
          expect(screen.getByRole('button', { name: 'Dismiss confirmation' })).toBeTruthy();
          expect(
            screen.queryByRole('button', { name: /New stock order|Retry stock order/ }),
          ).toBeNull();
          expect(sessionStorage.getItem(key)).toBe(id);
        }
        if (outcome === 'refresh failed') {
          await userEvent.click(screen.getByRole('button', { name: 'Dismiss confirmation' }));
          expect(document.activeElement).toBe(screen.getByLabelText('Search by order number'));
        }
      } finally {
        sessionStorage.removeItem(key);
      }
    },
  );

  it('#1226 skips stale loading notices when successive article searches finish quickly', async () => {
    const user = userEvent.setup();
    const articleId = crypto.randomUUID();
    const match = (number: string) => ({
      node: {
        id: articleId,
        articleId,
        articleNumber: number,
        articleName: 'Bracket',
        operationCount: 1,
      },
    });
    renderBoard([
      pageQuery(connection([]), {}, stockPermissions),
      ...['', 'B', 'BX'].map((search) => ({
        request: { query: StockArticles, variables: { search } },
        delay: 0,
        result: {
          data: {
            coreRoutings: {
              edges: search === 'BX' ? [] : [match(search ? 'BR' : 'AR')],
              pageInfo: { hasNextPage: false },
            },
          },
        },
      })),
    ]);
    await waitFor(() => expect(spoken()).toBe('0 matching production orders. Page 1.'));
    const messages: string[] = [];
    const observer = new MutationObserver(() => {
      const message = spoken();
      if (message) messages.push(message);
    });
    observer.observe(screen.getByText('0 matching production orders. Page 1.'), {
      childList: true,
    });
    try {
      await user.click(screen.getByRole('button', { name: 'New stock order' }));
      const dialog = within(screen.getByRole('dialog'));
      const search = dialog.getByLabelText(/Find an article/);
      await dialog.findByRole('option', { name: 'AR, Bracket' });
      await user.type(search, 'B');
      await dialog.findByRole('option', { name: 'BR, Bracket' });
      await user.type(search, 'X');
      await waitFor(() => expect(messages).toContain('No matching articles. Change the search.'), {
        timeout: 2000,
      });
      expect(messages).not.toContain('Loading articles…');
    } finally {
      observer.disconnect();
    }
  });

  it('#1226 announces article loading while the stock order dialog waits for its choices', async () => {
    renderBoard([
      pageQuery(connection([]), {}, stockPermissions),
      { request: { query: StockArticles, variables: { search: '' } }, delay: Infinity },
    ]);
    await userEvent.click(await screen.findByRole('button', { name: 'New stock order' }));
    const loading = within(screen.getByRole('dialog')).getByText('Loading articles…');
    expect(loading.closest('[role="status"], [aria-live]')).toBeNull();
    await waitFor(() => expect(spoken()).toBe('Loading articles…'));
  });

  function stockArticles(articleId: string) {
    return {
      request: { query: StockArticles, variables: { search: '' } },
      result: {
        data: {
          coreRoutings: {
            edges: [
              { node: { id: articleId, articleId, articleNumber: 'A1', articleName: 'Gear' } },
            ],
            pageInfo: { hasNextPage: false },
          },
        },
      },
    };
  }

  it('announces a duplicate stock order number and clears its field error on edit', async () => {
    const user = userEvent.setup();
    const articleId = crypto.randomUUID();
    renderWithFormats(
      [
        stockArticles(articleId),
        {
          request: { query: PlanningCreateProductionOrder, variables: () => true },
          result: {
            errors: [
              {
                message: 'Ordernumret används redan.',
                extensions: {
                  code: 'CONFLICT',
                  errorCode: 'planning.production_order.number_taken',
                },
              },
            ],
          },
        },
      ],
      formats,
      false,
      '',
      () => <StockOrderEntry recoveryKey="draft" close={() => {}} created={() => {}} />,
    );
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Article' }), articleId);
    await user.type(screen.getByLabelText('Quantity'), '3');
    await user.type(screen.getByLabelText('Deadline date'), '25.10.2026');
    const number = screen.getByLabelText(/^Order number/);
    await user.type(number, 'PO-42');
    await user.click(screen.getByRole('button', { name: 'Create order' }));
    const message = 'This order number is already in use at this plant. Enter a different number.';
    const inline = await screen.findByText(message, { selector: 'form *' });
    expect(number.getAttribute('aria-invalid')).toBe('true');
    expect(number.getAttribute('aria-describedby')).toBe(inline.id);
    expect(inline.closest('[role="alert"], [aria-live]')).toBeNull();
    await waitFor(() => expect(spoken()).toBe(message));
    expect(sessionStorage.getItem('draft')).toBeNull();
    await user.type(number, '1');
    expect(number.hasAttribute('aria-invalid')).toBe(false);
    expect(inline.isConnected).toBe(false);
  });

  it('keeps the unconfirmed stock order ID and announces how to check a conflicting retry', async () => {
    const user = userEvent.setup();
    const articleId = crypto.randomUUID();
    const id = crypto.randomUUID();
    const input = { id, articleId, quantity: '3', deadlineDate: '2026-10-25' };
    sessionStorage.setItem('draft', id);
    try {
      renderWithFormats(
        [
          {
            request: { query: PendingStockOrder, variables: { id } },
            result: { data: { planningProductionOrder: null } },
          },
          stockArticles(articleId),
          {
            request: { query: PlanningCreateProductionOrder, variables: { input } },
            result: {
              errors: [
                {
                  message: 'Order-ID används redan.',
                  extensions: { code: 'CONFLICT', errorCode: 'planning.production_order.id_taken' },
                },
              ],
            },
          },
        ],
        formats,
        false,
        '',
        () => <StockOrderEntry recoveryKey="draft" close={() => {}} created={() => {}} />,
      );
      await user.selectOptions(await screen.findByRole('combobox', { name: 'Article' }), articleId);
      await user.type(screen.getByLabelText('Quantity'), '3');
      await user.type(screen.getByLabelText('Deadline date'), '25.10.2026');
      await user.click(screen.getByRole('button', { name: 'Create order' }));
      const message =
        'This order ID is already in use. Check Production orders before trying again.';
      await screen.findByText(message, { selector: 'form *' });
      await waitFor(() => expect(spoken()).toBe(message));
      expect(screen.getByLabelText(/^Order number/).hasAttribute('aria-invalid')).toBe(false);
      expect(sessionStorage.getItem('draft')).toBe(id);
    } finally {
      sessionStorage.removeItem('draft');
    }
  });

  it('keeps the stock order page draft and its date format while reconnecting', async () => {
    const user = userEvent.setup();
    const articleId = crypto.randomUUID();
    const { refresh } = renderWithFormats([stockArticles(articleId)], undefined, true, '', () => (
      <StockOrderEntry recoveryKey="draft" close={() => {}} created={() => {}} />
    ));
    await screen.findByText('Loading plant formats…');
    expect(screen.queryByLabelText(/^Deadline date/)).toBeNull();
    refresh(formats);
    await user.selectOptions(await screen.findByRole('combobox', { name: /^Article/ }), articleId);
    await user.type(screen.getByLabelText(/^Deadline date/), '25.10.2026');
    const quantity = screen.getByRole('textbox', { name: /^Quantity/ });
    refresh(undefined, true);
    await screen.findByText('Loading plant formats…');
    await user.type(quantity, '3');
    expect(screen.getByRole('textbox', { name: /^Quantity/ })).toHaveProperty('value', '');
    refresh({ ...formats, dateFormat: 'mdySlash' });
    expect(screen.getByDisplayValue('25.10.2026')).toBeTruthy();
    expect(screen.getByText('DD.MM.YYYY')).toBeTruthy();
    expect(screen.getByDisplayValue('A1, Gear')).toBeTruthy();
    await user.type(quantity, '7');
    expect(screen.getByDisplayValue('7')).toBeTruthy();
  });

  it('waits for the initial plant formats before opening a stock order', async () => {
    const { refresh } = renderWithFormats(
      [
        pageQuery(connection([]), {}, stockPermissions),
        { request: { query: StockArticles, variables: { search: '' } }, delay: Infinity },
      ],
      undefined,
      true,
    );
    const trigger = await screen.findByRole('button', { name: 'New stock order' });
    expect(trigger.hasAttribute('disabled')).toBe(true);
    refresh(formats);
    await userEvent.click(trigger);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/Example: 1\.234,5/)).toBeTruthy();
    expect(dialog.getByText('DD.MM.YYYY')).toBeTruthy();
    expect(dialog.getByText('2:05 pm or 14:05')).toBeTruthy();
  });

  it('retries a stored ID with the exact quantity and wall time in the formats at open across reconnect', async () => {
    const user = userEvent.setup();
    const key = 'northmes.stock-order:planner:plant';
    const id = crypto.randomUUID();
    const articleId = crypto.randomUUID();
    const input = {
      id,
      articleId,
      quantity: '123456789012.123456',
      deadlineDate: '2026-10-25',
      deadlineTime: '02:30',
    };
    const created = { ...order('PO-42', input.quantity, 'planned', bracket), ...input };
    sessionStorage.setItem(key, id);
    try {
      const { refresh } = renderWithFormats(
        [
          pageQuery(connection([]), {}, stockPermissions),
          {
            request: { query: PendingStockOrder, variables: { id } },
            result: { data: { planningProductionOrder: null } },
          },
          {
            request: { query: StockArticles, variables: { search: '' } },
            result: {
              data: {
                coreRoutings: {
                  edges: [
                    {
                      node: {
                        id: articleId,
                        articleId,
                        articleNumber: bracket.code,
                        articleName: bracket.name,
                        operationCount: 1,
                      },
                    },
                  ],
                  pageInfo: { hasNextPage: false },
                },
              },
            },
          },
          {
            request: { query: PlanningCreateProductionOrder, variables: { input } },
            error: new Error('Response lost'),
          },
          {
            request: { query: PlanningCreateProductionOrder, variables: { input } },
            result: { data: { planningCreateProductionOrder: created } },
          },
          pageQuery(connection([created]), {}, stockPermissions),
        ],
        formats,
      );
      const retry = await screen.findByRole('button', { name: 'Retry stock order' });
      await waitFor(() => expect(retry.hasAttribute('aria-busy')).toBe(false));
      await user.click(retry);
      const dialog = within(screen.getByRole('dialog'));
      await user.selectOptions(await dialog.findByRole('combobox', { name: 'Article' }), articleId);
      const quantity = dialog.getByLabelText('Quantity');
      await user.type(quantity, '12.34,5');
      await user.type(dialog.getByLabelText('Deadline date'), '25.10.2026');
      await user.type(dialog.getByLabelText(/^Deadline time/), '2:30 am');
      const submit = dialog.getByRole('button', { name: 'Create order' });
      await user.click(submit);
      await waitFor(() => expect(spoken()).toBe('Enter a number like 1.234,5.'));
      expect(dialog.getByText(/Enter the original values using the formats shown/)).toBeTruthy();
      await user.clear(quantity);
      await user.type(quantity, '123.456.789.012,123456');
      await user.click(submit);
      await dialog.findByText(/Could not confirm creation/);
      expect(sessionStorage.getItem(key)).toBe(id);
      refresh();
      expect(dialog.getByText('DD.MM.YYYY')).toBeTruthy();
      await user.click(submit);
      const row = await rowOf('PO-42');
      expect(cellOf(row, 'Deadline').textContent).toBe('2026-10-25 02:30');
      expect(cellOf(row, 'Quantity').textContent).toBe('123\u00a0456\u00a0789\u00a0012,123456');
      expect(sessionStorage.getItem(key)).toBeNull();
    } finally {
      sessionStorage.removeItem(key);
    }
  });

  it('creates the first stock order using just an article, quantity and deadline date', async () => {
    const user = userEvent.setup();
    const coreViewer = {
      userId: 'planner',
      plants: [{ plantId: 'plant' }],
      __typename: 'Viewer',
      plantPermissions: [
        'core.article:read',
        'core.routing:read',
        'planning.productionOrder:read',
        'planning.productionOrder:create',
        'planning.productionOrder:release',
      ],
    };
    const articleId = crypto.randomUUID();
    let retryId: string | undefined;
    const created = {
      ...order('PO-42', '12.500000', 'planned', bracket),
      deadlineDate: '2028-02-29',
    };
    renderBoard([
      {
        request: { query: PlanningBoard },
        result: {
          data: {
            coreViewer,
            planningDeadlineRule: {
              __typename: 'PlanningDeadlineRule',
              value: 'startOfDay',
              source: 'default',
            },
            planningProductionOrderList: connection([]),
          },
        },
      },
      {
        request: { query: StockArticles, variables: { search: '' } },
        result: { data: { coreRoutings: { edges: [], pageInfo: { hasNextPage: false } } } },
      },
      {
        request: { query: StockArticles, variables: { search: '' } },
        result: {
          data: {
            coreRoutings: {
              edges: [
                {
                  node: {
                    id: articleId,
                    articleId,
                    articleNumber: bracket.code,
                    articleName: bracket.name,
                    operationCount: 1,
                  },
                },
              ],
              pageInfo: { hasNextPage: false },
            },
          },
        },
      },
      {
        request: { query: PlanningCreateProductionOrder, variables: () => true },
        result: {
          errors: [
            {
              message: 'Routing removed.',
              extensions: {
                code: 'PRECONDITION',
                errorCode: 'planning.production_order.routing_required',
              },
            },
          ],
        },
      },
      {
        delay: 300,
        request: {
          query: PlanningCreateProductionOrder,
          variables: ({ input }) => {
            retryId = input.id;
            return true;
          },
        },
        error: new Error('Response lost'),
      },
      {
        request: {
          query: PlanningCreateProductionOrder,
          variables: ({ input }) =>
            input.id === retryId &&
            input.articleId === articleId &&
            input.quantity === '12.5' &&
            input.deadlineDate === '2028-02-29' &&
            input.deadlineTime === undefined &&
            input.priority === undefined &&
            input.number === undefined &&
            Boolean(input.id),
        },
        result: { data: { planningCreateProductionOrder: created } },
      },
      {
        request: { query: PlanningBoard },
        result: {
          data: {
            coreViewer,
            planningDeadlineRule: {
              __typename: 'PlanningDeadlineRule',
              value: 'startOfDay',
              source: 'default',
            },
            planningProductionOrderList: connection([created]),
          },
        },
      },
    ]);
    await user.click(await screen.findByRole('button', { name: 'New stock order' }));
    const firstDialog = within(screen.getByRole('dialog'));
    expect(await firstDialog.findByText(/Assign an article to this plant/)).toBeTruthy();
    await waitFor(() => expect(spoken()).toContain('Assign an article to this plant'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    // A company administrator adds the first routing while the planner stays signed in.
    await user.click(await screen.findByRole('button', { name: 'New stock order' }));
    const select = await screen.findByRole('combobox', { name: 'Article' });
    await user.selectOptions(select, articleId);
    await user.type(screen.getByLabelText('Quantity'), '12.5');
    await user.type(screen.getByLabelText('Deadline date'), '2028-02-29');
    const priority = screen.getByLabelText(/^Priority/);
    for (const invalid of ['0', '1.5', '10000', '1e2']) {
      await user.type(priority, invalid);
      await user.click(screen.getByRole('button', { name: 'Create order' }));
      const message = 'Enter a whole number from 1 to 9999 for priority, or leave it empty.';
      expect(priority.getAttribute('aria-invalid')).toBe('true');
      const inline = within(screen.getByRole('dialog')).getByText(message);
      expect(priority.getAttribute('aria-describedby')?.split(' ')).toContain(inline.id);
      expect(inline.closest('[role="alert"], [aria-live]')).toBeNull();
      if (invalid === '0') {
        await waitFor(() => expect(spoken()).toBe(message));
        await user.click(screen.getByRole('button', { name: 'Create order' }));
        await waitFor(() => expect(spoken()).toBe(''));
        await waitFor(() => expect(spoken()).toBe(message));
      }
      await user.clear(priority);
      expect(priority.hasAttribute('aria-invalid')).toBe(false);
    }
    await user.click(screen.getByRole('button', { name: 'Create order' }));
    const dialog = within(screen.getByRole('dialog'));
    await dialog.findByText('Routing removed.');
    await waitFor(() => expect(spoken()).toBe('Routing removed.'), { timeout: 2000 });
    expect(dialog.queryByRole('alert')).toBeNull();
    expect(sessionStorage.getItem('northmes.stock-order:planner:plant')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Create order' }));
    await user.keyboard('{Escape}');
    expect(await dialog.findByText(/Could not confirm creation/)).toBeTruthy();
    await waitFor(() =>
      expect(spoken()).toBe('Could not confirm creation. Retry with the same entries.'),
    );
    await user.click(screen.getByRole('button', { name: 'Create order' }));
    expect(await screen.findByRole('button', { name: 'Release order PO-42' })).toBeTruthy();
    await waitFor(() => expect(spoken()).toBe('Order PO-42 was created.'));
    expect(
      screen.getByText('Order PO-42 was created.', { selector: 'span' }).closest('[role="status"]'),
    ).toBeNull();
  });
  it('identifies a historical release with no saved operations and offers no second release', async () => {
    renderBoard([
      boardQuery({
        ...order('7100', '5', 'released', bracket, 7),
        routingSnapshotStatus: 'missing',
      }),
    ]);
    const row = await rowOf('7100');
    expect(cellOf(row, 'Status').textContent).toContain('Released');
    expect(
      within(row).getByText('No saved operations. Check the original order records.'),
    ).toBeTruthy();
    expect(within(row).getAllByRole('button')).toEqual([
      within(row).getByRole('button', { name: /Inspect order 7100/ }),
    ]);
  });

  it('E07-S01 shows an inherited shift end without guessing a time or allowing edits', async () => {
    renderBoard([
      boardQuery({ ...order('7104', '40', 'planned', bracket), deadlineDate: '2028-02-29' }),
    ]);
    const row = await rowOf('7104');
    expect(cellOf(row, 'Deadline').textContent).toBe('2028-02-29 End of shift (company)');
    expect(within(row).queryByRole('button', { name: /Edit deadline/ })).toBeNull();
  });

  it('lets a planner replace a date-only deadline with midnight on the version they opened', async () => {
    const user = userEvent.setup();
    const original = { ...order('7103', '40', 'planned', bracket, 7), deadlineDate: '2028-02-29' };
    renderBoard([
      {
        request: { query: PlanningBoard },
        result: {
          data: {
            coreViewer: {
              userId: 'planner',
              plants: [{ plantId: 'plant' }],
              __typename: 'Viewer',
              plantPermissions: ['planning.productionOrder:update'],
            },
            planningDeadlineRule: {
              __typename: 'PlanningDeadlineRule',
              value: 'startOfDay',
              source: 'default',
            },
            planningProductionOrderList: connection([original]),
          },
        },
      },
      {
        request: {
          query: PlanningSetProductionOrderDeadline,
          variables: {
            input: {
              id: original.id,
              expectedVersion: 7,
              deadlineDate: original.deadlineDate,
              deadlineTime: '00:00',
            },
          },
        },
        result: {
          data: {
            planningSetProductionOrderDeadline: { ...original, version: 8, deadlineTime: '00:00' },
          },
        },
      },
    ]);
    const row = await rowOf('7103');
    expect(cellOf(row, 'Deadline').textContent).toContain(
      '2028-02-29 Start of day, 00:00 (default)',
    );
    expect(within(row).queryByRole('button', { name: 'Release order 7103' })).toBeNull();
    await user.click(within(row).getByRole('button', { name: 'Edit deadline for order 7103' }));
    expect(screen.getByRole('dialog').textContent).toContain('Start of day, 00:00 (default)');
    await user.type(screen.getByLabelText(/Deadline time/), '00:00');
    await user.click(screen.getByRole('button', { name: 'Save deadline' }));
    expect(await within(row).findByText('2028-02-29 00:00')).toBeTruthy();
  });
  it('E02-S05 the release list marks its table busy and draws skeleton rows until the production orders arrive', async () => {
    renderBoard([{ ...boardQuery(order('PO-1', '40.000000', 'planned', bracket)), delay: 50 }]);

    const table = await screen.findByRole('table', { name: 'Production orders' });
    expect(table.getAttribute('aria-busy')).toBe('true');
    expect(table.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    await rowOf('PO-1');
    expect(table.getAttribute('aria-busy')).toBeNull();
    expect(table.querySelectorAll('[data-slot="skeleton"]').length).toBe(0);
  });

  it('E02-S05 the release list lists production orders in a data table: order, article code and name, quantity without trailing zeros, status in words and Release', async () => {
    renderBoard([
      boardQuery(
        order('7101', '40.000000', 'planned', bracket),
        order('7102', '125.500000', 'released', hingePin, 2),
      ),
    ]);

    const table = await screen.findByRole('table', { name: 'Production orders' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Order', 'Article', 'Quantity', 'Deadline', 'Status', 'Actions']);
    const planned = await rowOf('7101');
    const inspect = within(cellOf(planned, 'Article')).getByRole('button', {
      name: 'Inspect order 7101: Bracket 40 mm BR-40',
    });
    expect(inspect.hasAttribute('aria-label')).toBe(false);
    expect(inspect.textContent).toBe('Inspect order 7101: Bracket 40 mm BR-40');
    const region = screen.getByRole('region', { name: 'Production orders, scrolls sideways' });
    expect(region.tabIndex).toBe(0);
    expect(region.contains(planned)).toBe(true);
    expect(cellOf(planned, 'Quantity').textContent).toBe('40');
    expect(cellOf(planned, 'Status').textContent).toBe('Planned');
    expect(
      within(cellOf(planned, 'Actions')).getByRole('button', { name: 'Release order 7101' }),
    ).toBeTruthy();

    const released = await rowOf('7102');
    expect(cellOf(released, 'Quantity').textContent).toBe('125,5');
    expect(cellOf(released, 'Status').textContent).toBe('Released');
    expect(within(released).getAllByRole('button')).toEqual([
      within(released).getByRole('button', { name: /Inspect order/ }),
    ]);
    expect(within(table).queryByText('2')).toBeNull();
  });

  it('E02-S05 an order whose article the reader cannot see shows the cell state of ui-222 LI35, and a status without a label shows as the API sent it', async () => {
    renderBoard([boardQuery(order('7103', '5.000000', 'on_hold', null))]);

    const row = await rowOf('7103');
    const article = cellOf(row, 'Article');
    expect(article.textContent).toBe('Inspect order 7103: Article not available to you');
    expect(
      within(screen.getByRole('region', { name: 'Selected order' })).getByText(
        'Article not available to you',
      ),
    ).toBeTruthy();
    expect(article.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(cellOf(row, 'Status').textContent).toBe('on_hold');
  });

  it('E02-S05 the release list shows the empty state when the plant has no production orders', async () => {
    renderBoard([boardQuery()]);

    expect(
      (await screen.findByRole('heading', { level: 2, name: 'No production orders yet' }))
        .textContent,
    ).toBe('No production orders yet');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it("E02-S05 the release list shows the page frame's error state when its query fails, and Try again loads the orders", async () => {
    renderBoard([
      { request: { query: PlanningBoard }, error: new Error('The API is not ready.') },
      boardQuery(order('7101', '40.000000', 'planned', bracket)),
    ]);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe(
      'Could not load the production orders',
    );
    expect(alert.textContent).toContain('Check the connection, then try again.');
    expect(screen.queryByRole('table')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await rowOf('7101')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('E02-S05 the Release button sends planningReleaseProductionOrder with the version and the row shows Released', async () => {
    const user = userEvent.setup();
    // One answer for the board's query: a second run of it would find no mock and fail, so the row
    // can only change through the mutation's result in the cache.
    renderBoard([
      boardQuery(order('7101', '40.000000', 'planned', bracket)),
      releaseOf('order-7101', {
        data: {
          planningReleaseProductionOrder: {
            __typename: 'ProductionOrder',
            id: 'order-7101',
            status: 'released',
            routingSnapshotStatus: 'recorded',
            version: 2,
          },
        },
      }),
    ]);

    const row = await rowOf('7101');
    await user.click(within(row).getByRole('button', { name: 'Release order 7101' }));

    await waitFor(() => expect(cellOf(row, 'Status').textContent).toBe('Released'));
    expect(within(row).getAllByRole('button')).toEqual([
      within(row).getByRole('button', { name: /Inspect order/ }),
    ]);
  });

  it('E02-S05 a double click on Release sends one release, and the row shows Released with no failure', async () => {
    const user = userEvent.setup();
    // The mock answers two releases and counts them: a released order has no button, so the
    // failure of a second, unanswered release would leave nothing on screen.
    let releases = 0;
    renderBoard([
      boardQuery(order('7101', '40.000000', 'planned', bracket)),
      {
        request: {
          query: PlanningReleaseProductionOrder,
          variables: ({ input }) => {
            releases += 1;
            return input.id === 'order-7101' && input.expectedVersion === 1;
          },
        },
        maxUsageCount: 2,
        result: {
          data: {
            planningReleaseProductionOrder: {
              __typename: 'ProductionOrder',
              id: 'order-7101',
              status: 'released',
              routingSnapshotStatus: 'recorded',
              version: 2,
            },
          },
        },
      },
    ]);

    const row = await rowOf('7101');
    await user.dblClick(within(row).getByRole('button', { name: 'Release order 7101' }));

    await waitFor(() => expect(cellOf(row, 'Status').textContent).toBe('Released'));
    expect(releases).toBe(1);
    expect(within(row).queryByRole('alert')).toBeNull();
  });

  it('E02-S05 a rejected release shows the message and errorCode in the row', async () => {
    const user = userEvent.setup();
    renderBoard([
      boardQuery(order('7101', '40.000000', 'planned', bracket)),
      // The answer of a validator's veto: no data, and one error with the validator's message.
      releaseOf('order-7101', {
        data: null,
        errors: [
          {
            message: 'Order 7101 asks for 40, above the release limit of 25',
            path: ['planningReleaseProductionOrder'],
            extensions: {
              code: 'PRECONDITION',
              errorCode: 'core.command_rejected',
              details: { rejectedBy: 'example-validator' },
            },
          },
        ],
      }),
    ]);

    const row = await rowOf('7101');
    await user.click(within(row).getByRole('button', { name: 'Release order 7101' }));

    expect((await within(row).findByRole('alert')).textContent).toBe(
      'Order 7101 asks for 40, above the release limit of 25 (core.command_rejected)',
    );
    expect(cellOf(row, 'Status').textContent).toBe('Planned');
    expect(within(row).getByRole('button', { name: 'Release order 7101' })).toBeTruthy();
  });
});
