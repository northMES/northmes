// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CoreCustomer } from '../../../src/modules/core/customer.graphql.ts';
import { CoreCustomerByCode } from '../../../src/modules/core/screens/customer/customer-by-code.graphql.ts';
import {
  CustomerOrderHistory,
  type CustomerOrderHistoryQuery,
} from '../../../src/modules/core/screens/customer/customer-order-history.graphql.ts';
import { CoreCustomers } from '../../../src/modules/core/screens/customers/customers.graphql.ts';
import { CoreUpdateCustomer } from '../../../src/modules/core/screens/edit-customer/update-customer.graphql.ts';
import { CoreCreateCustomer } from '../../../src/modules/core/screens/new-customer/create-customer.graphql.ts';
import { viewerQuery } from './access-fixtures.ts';
import { holdRequests, plant, renderCoreAt, spoken } from './core-app.tsx';
import '../../../src/modules/core/screens.ts';

afterEach(cleanup);
const buyer = {
  __typename: 'Customer',
  id: '01999999-9999-7999-8999-999999999999',
  code: 'P-1',
  name: 'Valve works',
  version: 7,
  archivedAt: null,
};
const rights = ['core.customer:read', 'core.customer:update', 'core.customer:archive'];

const detailHref = coreLinks.customers.customer({ plant, customerId: buyer.id }).href;
const customerRead = {
  request: { query: CoreCustomer, variables: { id: buyer.id } },
  result: { data: { coreCustomer: buyer } },
};
const withOrders = [...rights, 'planning.customerOrder:read'];
const order: HistoryOrder = {
  __typename: 'CustomerOrder',
  id: 'order-1',
  customerId: buyer.id,
  number: 'CO-51',
  customerOwnNumber: 'PO-32',
};
const historyRequest = { query: CustomerOrderHistory, variables: { customerId: buyer.id } };

type HistoryOrder = CustomerOrderHistoryQuery['planningCustomerOrders']['edges'][number]['node'];
function history(nodes: HistoryOrder[], after?: string, more = false, customerId = buyer.id) {
  return {
    request: {
      query: CustomerOrderHistory,
      variables: { customerId, ...(after && { after }) },
    },
    result: {
      data: {
        planningCustomerOrders: {
          edges: nodes.map((node) => ({ node })),
          pageInfo: { hasNextPage: more, endCursor: more ? 'next' : null },
        },
      },
    },
  };
}

it('#69 skips the order read without planning access', async () => {
  const reads: string[] = [];
  const monitor = holdRequests((op) => {
    reads.push(op.operationName ?? '');
    return false;
  });
  renderCoreAt(detailHref, [viewerQuery(rights, rights), customerRead], {
    customersSource: null,
    hold: monitor.link,
  });
  await screen.findByRole('button', { name: 'Archive' });
  expect(reads).not.toContain('CustomerOrderHistory');
  expect(screen.queryByRole('heading', { name: 'Customer orders' })).toBeNull();
});

it('#69 rejects a page containing another customer’s order and retries without losing the customer', async () => {
  renderCoreAt(
    detailHref,
    [
      viewerQuery(withOrders),
      customerRead,
      history([{ ...order, customerId: 'other' }]),
      history([order]),
    ],
    { customersSource: null },
  );
  await screen.findByText('Could not load customer orders.');
  expect(screen.queryByText('PO-32')).toBeNull();
  screen.getByRole('heading', { name: buyer.name });
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  const link = await screen.findByRole('link', { name: 'CO-51' });
  expect(link.getAttribute('href')).toBe(
    planningLinks.customerOrders.customerOrder(
      { plant, customerOrderId: order.id },
      { source: 'plant' },
    ).href,
  );
  screen.getByText('PO-32');
});

it('#69 pages archived customer orders by resolved ID and recovers when the next page disappears', async () => {
  const archived = { ...buyer, archivedAt: '2026-01-01T00:00:00Z' };
  renderCoreAt(
    coreLinks.customers.customer({ plant, customerId: buyer.code }).href,
    [
      viewerQuery(withOrders),
      {
        request: { query: CoreCustomerByCode, variables: { code: buyer.code } },
        result: { data: { coreCustomerByCode: archived } },
      },
      history([order], undefined, true),
      {
        request: { ...historyRequest, variables: { customerId: buyer.id, after: 'next' } },
        error: new Error('offline'),
      },
      history([], 'next'),
      history([{ ...order, customerOwnNumber: null }], undefined, true),
    ],
    { customersSource: null },
  );
  await screen.findByText('PO-32');
  screen.getByText('Archived');
  await userEvent.click(screen.getByRole('button', { name: 'Next orders' }));
  await screen.findByText('Could not load customer orders.', { selector: '#announcer-assertive' });
  screen.getByText('Could not load customer orders.', { selector: 'p' });
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('No more customer orders.', { selector: '#announcer-polite' });
  screen.getByText('No more customer orders.', { selector: 'p' });
  expect(document.getElementById('announcer-assertive')?.textContent).toBe('');
  expect(screen.queryByText('PO-32')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Previous orders' }));
  await screen.findByRole('link', { name: 'CO-51' });
  await screen.findByText('Customer orders, page 1', { selector: '#announcer-polite' });
  expect(screen.queryByText(/Customer reference/)).toBeNull();
});

it('#69 switching customers clears the previous orders and cursor even when the new history is empty', async () => {
  const other = {
    ...buyer,
    id: '01999999-9999-7999-8999-999999999998',
    name: 'Zinc works',
    code: 'P-2',
  };
  const router = renderCoreAt(
    detailHref,
    [
      viewerQuery(withOrders),
      customerRead,
      history([order], undefined, true),
      history([{ ...order, id: 'order-2', number: 'CO-52' }], 'next'),
      {
        request: { query: CoreCustomer, variables: { id: other.id } },
        result: { data: { coreCustomer: other } },
      },
      history([], undefined, false, other.id),
    ],
    {
      customersSource: null,
    },
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Next orders' }));
  await screen.findByRole('link', { name: 'CO-52' });
  expect(screen.queryByText('CO-51')).toBeNull();
  await act(() =>
    router.navigate({ to: coreLinks.customers.customer({ plant, customerId: other.id }).href }),
  );
  await screen.findByText('No customer orders for this customer.');
  expect(screen.queryByText('CO-52')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Previous orders' })).toBeNull();
});

it('#69 keeps customer identity when the API refuses order access', async () => {
  renderCoreAt(
    detailHref,
    [
      viewerQuery(withOrders),
      customerRead,
      {
        request: historyRequest,
        result: {
          errors: [
            { message: 'Denied', extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } },
          ],
        },
      },
    ],
    { customersSource: null },
  );
  await screen.findByText('You cannot see customer orders');
  screen.getByRole('heading', { name: buyer.name });
  expect(screen.queryByText('No customer orders for this customer.')).toBeNull();
});

function list(name: string, variables = {}, more = false) {
  return {
    request: {
      query: CoreCustomers,
      variables: {
        first: 25,
        includeArchived: false,
        orderBy: [{ field: 'NAME', direction: 'ASC' }],
        ...variables,
      },
    },
    result: {
      data: {
        coreCustomers: {
          totalCount: more || 'after' in variables ? 26 : 1,
          pageInfo: {
            hasNextPage: more,
            hasPreviousPage: 'after' in variables,
            startCursor: 'first',
            endCursor: 'last',
          },
          edges: [{ node: { ...buyer, name } }],
        },
      },
    },
  };
}

it.each([
  coreLinks.customers({ plant }).href,
  coreLinks.customers.customer({ plant, customerId: buyer.id }).href,
])('#69 CU1 requires an explicit switch to live customers at %s', async (href) => {
  renderCoreAt(
    `${href}?preview=empty`,
    [
      viewerQuery(rights, rights),
      list('Valve works'),
      {
        request: { query: CoreCustomer, variables: { id: buyer.id } },
        result: { data: { coreCustomer: buyer } },
      },
    ],
    { examples: false, customersSource: null },
  );
  const open = await screen.findByRole('link', { name: 'Open live data' });
  expect(open.getAttribute('href')).toBe(href);
  await userEvent.click(open);
  if (href === coreLinks.customers({ plant }).href) await screen.findByText('Valve works');
  else await screen.findByRole('button', { name: 'Archive' });
});

it('#69 returning to cached customer pages reads company changes to both list and detail', async () => {
  const index = coreLinks.customers({ plant }).href;
  const detail = coreLinks.customers.customer({ plant, customerId: buyer.id }).href;
  const request = { query: CoreCustomer, variables: { id: buyer.id } };
  const router = renderCoreAt(
    index,
    [
      viewerQuery(rights, rights),
      list('Valve works'),
      { request, result: { data: { coreCustomer: buyer } } },
      list('Updated works'),
      { request, result: { data: { coreCustomer: { ...buyer, name: 'Updated again' } } } },
    ],
    { examples: false },
  );
  await screen.findByText('Valve works');
  await act(() => router.navigate({ to: detail }));
  await screen.findByRole('heading', { name: 'Valve works' });
  await act(() => router.navigate({ to: index }));
  await screen.findByText('Updated works');
  await act(() => router.navigate({ to: detail }));
  await screen.findByRole('heading', { name: 'Updated again' });
});

it('#69 Next keeps focus while loading and announces the last page when ready', async () => {
  const user = userEvent.setup();
  const held = holdRequests((op) => op.variables.after === 'last');
  renderCoreAt(
    coreLinks.customers({ plant }).href,
    [
      viewerQuery(rights, rights),
      list('Valve works', {}, true),
      list('Zinc works', { after: 'last' }),
    ],
    { customersSource: null, hold: held.link },
  );
  await screen.findByText('Valve works');
  const next = screen.getByRole('button', { name: 'Next' });
  next.focus();
  try {
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true'));
    expect(document.activeElement === next).toBe(true);
    expect(next.getAttribute('aria-busy')).toBe('true');
  } finally {
    held.release();
  }
  await screen.findByText('Zinc works');
  expect(document.activeElement === screen.getByRole('button', { name: 'Previous' })).toBe(true);
  await waitFor(() => expect(spoken()).toContain('26 customers. Page 2.'));
});

it('#69 a pending search keeps the newer archived filter', async () => {
  const user = userEvent.setup();
  const router = renderCoreAt(
    coreLinks.customers({ plant }, { source: 'plant' }).href,
    [
      viewerQuery(rights, rights),
      list('Valve works'),
      list('Valve works', { includeArchived: true }),
      list('Valve foundry', { includeArchived: true, search: 'Valve' }),
    ],
    { customersSource: null },
  );
  await screen.findByText('Valve works');
  await user.type(screen.getByRole('searchbox'), 'Valve');
  await user.click(screen.getByRole('checkbox', { name: 'Show archived' }));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ q: 'Valve' }));
  expect(router.state.location.search).toMatchObject({ archived: 1, source: 'plant' });
  await screen.findByText('Valve foundry');
});

it('#69 Save waits for the conflict reload and uses the reloaded version', async () => {
  const user = userEvent.setup();
  let reads = 0;
  const held = holdRequests((op) => op.operationName === 'CoreCustomer' && ++reads === 2);
  const request = { query: CoreCustomer, variables: { id: buyer.id } };
  const update = (expectedVersion: number) => ({
    query: CoreUpdateCustomer,
    variables: { input: { id: buyer.id, code: buyer.code, name: 'Draft', expectedVersion } },
  });
  const saved = { ...buyer, name: 'Draft', version: 10 };
  renderCoreAt(
    coreLinks.customers.customer.edit({ plant, customerId: buyer.id }).href,
    [
      viewerQuery(rights, rights),
      { request, result: { data: { coreCustomer: buyer } } },
      {
        request: update(7),
        result: {
          errors: [
            {
              message: 'Changed',
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            },
          ],
        },
      },
      { request, result: { data: { coreCustomer: { ...buyer, version: 9 } } } },
      { request: update(9), result: { data: { coreUpdateCustomer: saved } } },
      { request, result: { data: { coreCustomer: saved } } },
    ],
    { customersSource: null, hold: held.link },
  );
  const name = await screen.findByRole('textbox', { name: 'Name' });
  await user.clear(name);
  await user.type(name, 'Draft');
  const save = screen.getByRole('button', { name: 'Save customer' });
  await user.click(save);
  const reload = await screen.findByRole('button', { name: 'Reload customer' });
  try {
    await user.click(reload);
    expect(reload.getAttribute('aria-busy')).toBe('true');
    expect(save.getAttribute('aria-disabled')).toBe('true');
  } finally {
    held.release();
  }
  const code = screen.getByRole('textbox', { name: 'Customer number' });
  await waitFor(() => expect(document.activeElement === code).toBe(true));
  await user.click(save);
  await screen.findByRole('heading', { name: 'Draft' });
});

it('#69 a create retry that returns the earlier save keeps the changed number and name', async () => {
  const user = userEvent.setup();
  const grants = [...rights, 'core.customer:create'];
  let id = '';
  renderCoreAt(
    coreLinks.customers.new({ plant }).href,
    [
      viewerQuery(grants, grants),
      {
        request: {
          query: CoreCreateCustomer,
          variables: ({ input }: { input: Pick<typeof buyer, 'id' | 'code' | 'name'> }) => {
            id = input.id;
            return input.code === 'P-1' && input.name === 'Valve works';
          },
        },
        error: new Error('Lost response'),
      },
      {
        request: {
          query: CoreCreateCustomer,
          variables: ({ input }: { input: Pick<typeof buyer, 'id' | 'code' | 'name'> }) =>
            input.id === id && input.code === 'P-12' && input.name === 'Valve works AB',
        },
        result: () => ({ data: { coreCreateCustomer: { ...buyer, id } } }),
      },
    ],
    { customersSource: null },
  );
  const code = await screen.findByRole('textbox', { name: 'Customer number' });
  const name = screen.getByRole('textbox', { name: 'Name' });
  const save = screen.getByRole('button', { name: 'Save customer' });
  await user.type(code, 'P-1');
  await user.type(name, 'Valve works');
  await user.click(save);
  await screen.findByText('Your entries are kept. Try again.');
  await user.type(code, '2');
  await user.type(name, ' AB');
  await user.click(save);
  await screen.findByText(/An earlier attempt created customer P-1/);
  expect(screen.getByDisplayValue('P-12')).toBe(code);
  expect(screen.getByDisplayValue('Valve works AB')).toBe(name);
});

it('#69 a pending save locks the customer and blocks leaving until the saved detail opens', async () => {
  const user = userEvent.setup();
  const held = holdRequests((op) => op.operationName === 'CoreUpdateCustomer');
  const params = { plant, customerId: buyer.id };
  const edit = coreLinks.customers.customer.edit(params).href;
  const saved = { ...buyer, name: 'Valve factory', version: 8 };
  const request = { query: CoreCustomer, variables: { id: buyer.id } };
  const router = renderCoreAt(
    edit,
    [
      viewerQuery(rights, rights),
      { request, result: { data: { coreCustomer: buyer } } },
      {
        request: {
          query: CoreUpdateCustomer,
          variables: {
            input: { id: buyer.id, expectedVersion: 7, name: saved.name, code: buyer.code },
          },
        },
        result: { data: { coreUpdateCustomer: saved } },
      },
      { request, result: { data: { coreCustomer: saved } } },
    ],
    { customersSource: null, hold: held.link },
  );
  const name = await screen.findByRole('textbox', { name: 'Name' });
  await user.clear(name);
  await user.type(name, saved.name);
  await user.click(screen.getByRole('button', { name: 'Save customer' }));
  try {
    expect(name.matches(':disabled')).toBe(true);
    expect(screen.getByRole('textbox', { name: 'Customer number' }).matches(':disabled')).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Cancel' }).matches(':disabled')).toBe(true);
    await act(async () => {
      router.history.push(coreLinks.customers.customer(params).href);
    });
    expect(router.history.location.pathname).toBe(edit);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  } finally {
    held.release();
  }
  await screen.findByRole('heading', { name: saved.name, level: 1 });
  expect(router.state.location.pathname).toBe(coreLinks.customers.customer(params).href);
});

it.each([false, true])(
  '#69 a number link opens the live customer; company write permission: %s',
  async (company) => {
    renderCoreAt(
      '/acme/plant-a/customers/P-1',
      [
        viewerQuery(
          company ? [...rights, 'planning.customerOrder:read'] : rights,
          company ? rights : [],
        ),
        {
          request: { query: CoreCustomerByCode, variables: { code: 'P-1' } },
          result: { data: { coreCustomerByCode: buyer } },
        },
        ...(company ? [history([])] : []),
      ],
      { customersSource: null, companyScoped: true },
    );
    await screen.findByRole('heading', { name: 'Valve works', level: 1 });
    expect(screen.queryByText('Customer order lines')).toBeNull();
    const orders = screen.queryByRole('link', { name: 'View customer orders' });
    if (company) expect(orders?.getAttribute('href')).toContain(`customer=${buyer.id}`);
    else expect(orders).toBeNull();
    expect(Boolean(screen.queryByRole('button', { name: 'Archive' }))).toBe(company);
    expect(Boolean(screen.queryByRole('link', { name: 'Edit' }))).toBe(company);
    if (company) {
      await screen.findByText('No customer orders for this customer.', {
        selector: '#announcer-polite',
      });
      expect(screen.getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe(
        `/acme/plant-a/customers/${buyer.id}/edit`,
      );
    }
  },
);
