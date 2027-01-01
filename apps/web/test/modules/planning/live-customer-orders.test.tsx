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
  demoCompanies,
  fakeApi,
  Refusal,
  renderShellAt,
  viewer,
} from '../../settings-fixtures.tsx';

afterEach(cleanup);
const plant = 'acme/plant-a';
const id = '019a0000-0000-7000-8000-000000000022';
const buyer = { id: crypto.randomUUID(), code: 'B1', name: 'Buyer' };
const article = { id: crypto.randomUUID(), code: 'P1', name: 'Plate', stockUnit: 'PIECE' };
const header = {
  id,
  version: 2,
  number: 'Saved-701',
  customerId: buyer.id,
  customer: buyer,
  customerOwnNumber: null,
};
const line = {
  id: crypto.randomUUID(),
  customerOrderId: id,
  lineNumber: 10,
  version: 7,
  articleId: article.id,
  article,
  quantity: '999999999999.999999',
  allocatedQuantity: '0.000000',
  stockUnit: 'PIECE',
  expectedDeliveryDate: '2028-04-04',
  deliveringPlantId: null,
  customerOrder: header,
};
const detail = planningLinks.customerOrders.customerOrder(
  { plant, customerOrderId: id },
  { source: 'plant' },
).href;
const write = [
  'planning.customerOrder:create',
  'planning.customerOrder:update',
  'planning.customerOrder:assign',
];
it('E07-S02 keeps an explicit plant source when changing views and clearing the customer filter', async () => {
  const { fetch } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(['planning.customerOrder:read', 'core.customer:read'], []),
    PlanningCustomerOrders: () => ({ planningCustomerOrders: page(header) }),
    PlanningCustomerOrderLines: () => ({ planningCustomerOrderLines: page(line) }),
  });
  const router = renderShellAt(
    planningLinks.customerOrders({ plant }, { source: 'plant', customer: buyer.id }).href,
    shellModules,
    { fetch, companyScoped: true },
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Order lines' }));
  await waitFor(() =>
    expect(router.state.location.search).toEqual({
      source: 'plant',
      customer: buyer.id,
      view: 'lines',
    }),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Clear customer filter' }));
  await waitFor(() => expect(router.state.location.search).toEqual({ source: 'plant' }));
});
it('E07-S02 keeps the order search and drops the plant cursor on a plant switch', async () => {
  const seen = open(
    { PlanningCustomerOrders: () => ({ planningCustomerOrders: page(header) }) },
    [],
    `${planningLinks.customerOrders({ plant }).href}?q=Saved&after=old`,
  );
  await screen.findByRole('link', { name: header.number });
  await userEvent.click(screen.getByRole('button', { name: /switch plant$/ }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Plant B' }));
  await waitFor(() =>
    expect(seen.filter((r) => r.operationName === 'PlanningCustomerOrders').at(-1)).toEqual({
      operationName: 'PlanningCustomerOrders',
      plant: 'acme/plant-b',
      variables: { buyers: true, search: 'Saved' },
    }),
  );
});
it('E07-S02 announces failed supply reads and explains how to recover before saving', async () => {
  const refusal = new Refusal({ message: 'Unavailable', extensions: {} });
  const order = {
    id: crypto.randomUUID(),
    number: 'PO-420',
    version: 1,
    quantity: '10',
    stockUnit: 'PIECE',
    article,
  };
  let candidates = false;
  let links = false;
  open(
    {
      PlanningCustomerOrderLines: () => ({
        planningCustomerOrderLines: page({ ...line, allocatedQuantity: '1' }),
      }),
      CustomerLineSupply: ({ order }) =>
        order || !links ? refusal : { planningProductionOrderDemands: page() },
      CustomerSupplyCandidates: () =>
        candidates ? { planningProductionOrderList: page(order) } : refusal,
    },
    [],
    detail,
    companies,
    [
      'planning.productionOrder:read',
      'planning.productionOrder:update',
      'planning.customerOrder:supply',
    ],
  );
  const announced = (message: string) =>
    screen.findByText(message, { selector: '#announcer-assertive' });
  await announced('Could not load supply. Try again.');
  links = true;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('No supply linked at this plant.');
  await userEvent.click(screen.getByRole('button', { name: 'Allocate supply' }));
  await announced('Could not load production orders. Try again.');
  candidates = true;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await userEvent.selectOptions(await screen.findByLabelText('Production order'), order.id);
  await announced('Could not verify available supply. Reload.');
  expect(screen.getByRole('button', { name: 'Save allocation' }).hasAttribute('disabled')).toBe(
    true,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.getElementById('announcer-assertive')?.textContent).toBe('');
});
it('E07-S02 sends both saved versions and the exact allocation, then offers reload on conflict', async () => {
  const order = {
    id: crypto.randomUUID(),
    number: 'PO-420',
    version: 12,
    quantity: '100.000000',
    stockUnit: 'PIECE',
    article,
  };
  const seen = open(
    {
      CustomerLineSupply: () => ({ planningProductionOrderDemands: page() }),
      CustomerSupplyCandidates: () => ({ planningProductionOrderList: page(order) }),
      PlanningSetProductionOrderDemand: () =>
        new Refusal({
          message: 'Old',
          extensions: { errorCode: 'core.version_conflict', code: 'CONFLICT' },
        }),
    },
    [],
    detail,
    companies,
    [
      'planning.productionOrder:read',
      'planning.productionOrder:update',
      'planning.customerOrder:supply',
    ],
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Allocate supply' }));
  await userEvent.selectOptions(await screen.findByLabelText('Production order'), order.id);
  await userEvent.type(await screen.findByLabelText('Allocation quantity'), '6,000001');
  await userEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await screen.findByRole('button', { name: 'Reload' });
  await screen.findByText('The order or line changed. Reload before editing again.', {
    selector: '#announcer-assertive',
  });
  expect(seen).toContainEqual({
    operationName: 'PlanningSetProductionOrderDemand',
    plant,
    variables: {
      input: {
        id: order.id,
        expectedVersion: 12,
        expectedLineVersion: 7,
        customerOrderLineId: line.id,
        quantity: '6.000001',
      },
    },
  });
});
it('E07-S02 counts later pages of supply and credits only the allocation being replaced', async () => {
  const order = {
    id: crypto.randomUUID(),
    number: 'P-18',
    version: 12,
    quantity: '999999999999.999999',
    stockUnit: 'PIECE',
    article,
  };
  const current = {
    id: crypto.randomUUID(),
    productionOrderId: order.id,
    productionOrderVersion: 12,
    productionOrderNumber: order.number,
    customerOrderLineId: line.id,
    lineVersion: 7,
    quantity: '1.000001',
  };
  const other = {
    ...current,
    id: crypto.randomUUID(),
    customerOrderLineId: crypto.randomUUID(),
    quantity: '999999999997.999998',
  };
  const seen = open(
    {
      PlanningCustomerOrderLines: () => ({
        planningCustomerOrderLines: page({ ...line, allocatedQuantity: current.quantity }),
      }),
      CustomerSupplyCandidates: () => ({ planningProductionOrderList: page(order) }),
      CustomerLineSupply: ({ order, after }) => ({
        planningProductionOrderDemands: after
          ? page(other)
          : order
            ? {
                ...page(current),
                pageInfo: { ...page().pageInfo, hasNextPage: true, endCursor: 'next' },
              }
            : page(current),
      }),
    },
    [],
    detail,
    companies,
    [
      'planning.productionOrder:read',
      'planning.productionOrder:update',
      'planning.customerOrder:supply',
    ],
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Allocate supply' }));
  await userEvent.selectOptions(await screen.findByLabelText('Production order'), order.id);
  const quantity = await screen.findByLabelText('Allocation quantity');
  expect(screen.getByText(/Maximum 2,000001 pcs/)).toBeTruthy();
  expect(screen.getByDisplayValue('1,000001')).toBe(quantity);
  await userEvent.clear(quantity);
  await userEvent.type(quantity, '2,000002');
  await userEvent.click(screen.getByRole('button', { name: 'Save allocation' }));
  await screen.findByText(/exceeds the available production/);
  expect(seen.some((r) => r.operationName === 'PlanningSetProductionOrderDemand')).toBe(false);
});
function page<T>(...nodes: T[]) {
  return {
    totalCount: nodes.length,
    edges: nodes.map((node) => ({ node })),
    pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
  };
}
function open(
  answers: Answers = {},
  company: string[] = [],
  href = detail,
  directory = companies,
  extra: string[] = [],
) {
  const { fetch, seen } = fakeApi(
    {
      CoreCompanies: directory,
      CoreViewer: () =>
        viewer(
          [
            'planning.customerOrder:read',
            'core.customer:read',
            'core.article:read',
            ...write,
            ...extra,
          ],
          company,
        ),
      PlanningCustomerOrder: () => ({ planningCustomerOrder: header }),
      PlanningCustomerOrderLines: () => ({ planningCustomerOrderLines: page(line) }),
      OrderBuyers: () => ({ coreCustomers: page(buyer) }),
      OrderArticles: () => ({ coreArticles: page(article) }),
      ...answers,
    },
    directory,
  );
  renderShellAt(href, shellModules, { fetch, companyScoped: true });
  return seen;
}
it('E07-S02 the production order link reads a saved order even at an example plant and hides company actions from plant writers', async () => {
  open({}, [], detail, demoCompanies);
  await screen.findByText('Plate');
  expect(screen.getByText('999 999 999 999,999999 pcs')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Edit|Add line|Change plant|Allocate/ })).toBeNull();
});
it('E07-S02 keeps the saved article while loading and withdraws the announcement on cancel', async () => {
  const { fetch } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(['planning.customerOrder:read', 'core.article:read'], write),
    PlanningCustomerOrder: () => ({ planningCustomerOrder: header }),
    PlanningCustomerOrderLines: () => ({ planningCustomerOrderLines: page(line) }),
  });
  renderShellAt(detail, shellModules, { fetch, companyScoped: true });
  await userEvent.click(await screen.findByRole('button', { name: 'Edit line' }));
  await screen.findByText('Loading articles…', { selector: '#announcer-polite' });
  screen.getByDisplayValue('Plate (P1), pcs');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('button', { name: 'Edit line' });
  expect(screen.queryByText('Loading articles…')).toBeNull();
});
it.each([true, false])(
  'E07-S02 keeps the draft article across searches and the recorded unit on return (in results: %s)',
  async (included) => {
    const changed = { ...article, stockUnit: 'KILOGRAM' };
    const other = { id: crypto.randomUUID(), code: 'P2', name: 'Cable', stockUnit: 'METRE' };
    open(
      {
        OrderArticles: ({ search }) => ({
          coreArticles: search ? page() : included ? page(changed, other) : page(other),
        }),
      },
      write,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Edit line' }));
    await screen.findByRole('option', { name: 'Cable (P2), m' });
    const select = screen.getByLabelText('Article');
    const selected = () => screen.getByRole('option', { selected: true }).textContent;
    expect(selected()).toBe('Plate (P1), pcs');
    await userEvent.selectOptions(select, other.id);
    await userEvent.type(screen.getByLabelText('Find an article'), 'x');
    await screen.findByText('No matching articles.', { selector: 'p' });
    expect(selected()).toBe('Cable (P2), m');
    await userEvent.selectOptions(select, article.id);
    expect(selected()).toBe('Plate (P1), pcs');
  },
);
it('E07-S02 saves the draft customer when the next search only finds the original customer', async () => {
  const replacement = { id: crypto.randomUUID(), code: 'B2', name: 'Other' };
  const seen = open(
    {
      OrderBuyers: ({ search }) => ({
        coreCustomers: search ? page({ ...buyer, name: 'Buyer renamed' }) : page(replacement),
      }),
      PlanningUpdateCustomerOrder: () => ({
        planningUpdateCustomerOrder: { ...header, version: 3 },
      }),
    },
    write,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Edit order' }));
  await screen.findByRole('option', { name: 'Other (B2)' });
  await userEvent.selectOptions(screen.getByLabelText('Customer'), replacement.id);
  await userEvent.type(screen.getByLabelText('Find a customer'), 'B');
  await screen.findByRole('option', { name: 'Buyer renamed (B1)' });
  await userEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await screen.findByText('Customer order saved.', { selector: '#announcer-polite' });
  expect(
    seen.find((r) => r.operationName === 'PlanningUpdateCustomerOrder')?.variables,
  ).toMatchObject({ input: { customerId: replacement.id } });
});
it('E07-S02 returns to the first line after renaming order Z to A from page two', async () => {
  let order = { ...header, number: 'Z' };
  const first = page(line);
  const second = page({ ...line, id: crypto.randomUUID(), lineNumber: 20 });
  open(
    {
      PlanningCustomerOrder: () => ({ planningCustomerOrder: order }),
      PlanningCustomerOrderLines: ({ after }) => ({
        planningCustomerOrderLines: after
          ? order.number === 'Z'
            ? second
            : page()
          : {
              ...first,
              pageInfo: { ...first.pageInfo, hasNextPage: true, endCursor: `${order.number}-10` },
            },
      }),
      PlanningUpdateCustomerOrder: ({ input }) => {
        order = { ...order, number: (input as { number: string }).number, version: 3 };
        return { planningUpdateCustomerOrder: order };
      },
    },
    write,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByText('Line 20');
  await userEvent.click(screen.getByRole('button', { name: 'Edit order' }));
  const number = screen.getByLabelText('Order number');
  await userEvent.clear(number);
  await userEvent.type(number, 'A');
  await userEvent.click(screen.getByRole('button', { name: 'Save order' }));
  await screen.findByRole('heading', { name: 'Customer order A' });
  await screen.findByText('Line 10');
  await screen.findByText('Customer order saved.', { selector: '#announcer-polite' });
  await userEvent.click(screen.getByRole('button', { name: 'Edit order' }));
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  screen.getByRole('button', { name: 'Edit order' });
  expect(screen.queryByText('Customer order saved.')).toBeNull();
});
it('E07-S02 Previous returns from an empty line page even without a start cursor', async () => {
  const first = page(line);
  open({
    PlanningCustomerOrderLines: ({ after }) => ({
      planningCustomerOrderLines: after
        ? page()
        : {
            ...first,
            pageInfo: { ...first.pageInfo, hasNextPage: true, endCursor: 'Z-10' },
          },
    }),
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByText('No lines visible at this plant.');
  await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await screen.findByText('Line 10');
});
it('E07-S02 creates the order with the chosen customer and article after unrelated searches', async () => {
  const seen = open(
    {
      OrderBuyers: ({ search }) => ({ coreCustomers: search ? page() : page(buyer) }),
      OrderArticles: ({ search }) =>
        search
          ? new Refusal({ message: 'Unavailable', extensions: { code: 'INTERNAL' } })
          : { coreArticles: page(article) },
      PlanningCreateCustomerOrder: () => ({ planningCreateCustomerOrder: header }),
      PlanningCreateCustomerOrderLine: () => ({ planningCreateCustomerOrderLine: line }),
    },
    write,
    planningLinks.customerOrders.new({ plant }).href,
  );
  await userEvent.selectOptions(await screen.findByLabelText('Customer'), buyer.id);
  await userEvent.selectOptions(await screen.findByLabelText('Article'), article.id);
  await userEvent.type(screen.getByLabelText('Find a customer'), 'x');
  await screen.findByText('No matching customers.', { selector: 'p' });
  await screen.findByText('No matching customers.', { selector: '#announcer-polite' });
  screen.getByDisplayValue('Buyer (B1)');
  await userEvent.type(screen.getByLabelText('Find an article'), 'x');
  await screen.findByText('Could not load articles.', { selector: 'p' });
  await screen.findByText('Could not load articles.', { selector: '#announcer-assertive' });
  screen.getByDisplayValue('Plate (P1), pcs');
  await userEvent.type(screen.getByLabelText('Order number'), 'Saved-701');
  await userEvent.type(screen.getByLabelText('Quantity'), '2');
  await userEvent.type(screen.getByLabelText('Wanted date'), '2028-04-04');
  await userEvent.click(screen.getByRole('button', { name: 'Create customer order' }));
  await screen.findByText('Customer order created.', { selector: '#announcer-polite' });
  expect(
    seen.find((r) => r.operationName === 'PlanningCreateCustomerOrder')?.variables,
  ).toMatchObject({ input: { customerId: buyer.id } });
  expect(
    seen.find((r) => r.operationName === 'PlanningCreateCustomerOrderLine')?.variables,
  ).toMatchObject({ input: { articleId: article.id } });
});
it('E07-S02 retries missing choices and preserves the exact first line and saved header on retry', async () => {
  let ready = false;
  let saved = false;
  const seen = open(
    {
      OrderBuyers: () => ({ coreCustomers: ready ? page(buyer) : page() }),
      PlanningCreateCustomerOrder: () => ({ planningCreateCustomerOrder: header }),
      PlanningCreateCustomerOrderLine: () =>
        saved
          ? { planningCreateCustomerOrderLine: line }
          : new Refusal({ message: 'Line refused', extensions: { code: 'CONFLICT' } }),
    },
    write,
    planningLinks.customerOrders.new({ plant }).href,
  );
  await screen.findByText('No customers yet.', { selector: 'p' });
  await screen.findByText('No customers yet.', { selector: '#announcer-polite' });
  ready = true;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await userEvent.selectOptions(await screen.findByLabelText('Customer'), buyer.id);
  expect(screen.queryByText('No customers yet.')).toBeNull();
  await userEvent.selectOptions(screen.getByLabelText('Article'), article.id);
  await userEvent.type(screen.getByLabelText('Order number'), 'Saved-701');
  await userEvent.type(screen.getByLabelText('Quantity'), '999999999999,999999');
  await userEvent.type(screen.getByLabelText('Wanted date'), '2028-04-04');
  await userEvent.click(screen.getByRole('button', { name: 'Create customer order' }));
  await screen.findByText(/header is saved/i);
  await screen.findByText(
    'The header is saved. Open saved order or retry the first line. Line refused',
    {
      selector: '#announcer-assertive',
    },
  );
  saved = true;
  await userEvent.click(screen.getByRole('button', { name: 'Retry line' }));
  await screen.findByText('Plate');
  await screen.findByText('Customer order created.', { selector: '#announcer-polite' });
  expect(document.getElementById('announcer-assertive')?.textContent).toBe('');
  expect(seen.filter((r) => r.operationName === 'PlanningCreateCustomerOrder')).toHaveLength(1);
  const lines = seen.filter((r) => r.operationName === 'PlanningCreateCustomerOrderLine');
  expect(lines).toHaveLength(2);
  expect(lines[0]?.variables).toMatchObject({
    input: {
      quantity: '999999999999.999999',
      expectedDeliveryDate: '2028-04-04',
      customerOrderId: id,
    },
  });
  expect(lines[1]?.variables).toEqual(lines[0]?.variables);
});
it('E07-S02 a direct sibling move sends the line version to the company client', async () => {
  const company = companies().coreCompanies[0];
  const seen = open(
    {
      PlanningSetDeliveringPlant: () => ({
        planningSetDeliveringPlant: {
          id: line.id,
          version: 8,
          deliveringPlantId: company.plants[1].id,
        },
      }),
    },
    [...write, 'planning.customerOrder:read', 'core.article:read'],
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Change delivering plant' }));
  await userEvent.selectOptions(screen.getByLabelText('Delivering plant'), company.plants[1].id);
  await userEvent.click(screen.getByRole('button', { name: 'Save plant' }));
  await waitFor(() =>
    expect(seen).toContainEqual({
      operationName: 'PlanningSetDeliveringPlant',
      plant: null,
      variables: {
        input: {
          companyId: company.id,
          id: line.id,
          expectedVersion: 7,
          deliveringPlantId: company.plants[1].id,
        },
      },
    }),
  );
});
