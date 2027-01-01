// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, assert, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

const plant = 'acme/plant-a';
const plantId = '019a0000-0000-7000-8000-00000000a1a0';
const articleId = '019a0000-0000-7000-8000-000000000003';
const orderId = '019a0000-0000-7000-8000-000000000002';
const permissions = [
  'planning.productionOrder:read',
  'planning.productionOrder:create',
  'core.routing:read',
  'core.article:read',
];
const access = () => viewer(permissions, [], { [plantId]: permissions });

it('PO4 saves the displayed version and clears the deadline with the returned version', async () => {
  const editor = () =>
    viewer(['planning.productionOrder:read', 'planning.productionOrder:update'], []);
  const order = {
    __typename: 'ProductionOrder',
    id: orderId,
    number: 'PO-123',
    version: 7,
    priority: 9,
    deadlineDate: '2027-12-01',
    deadlineTime: null,
  };
  const { fetch, seen } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: editor,
    EditableProductionOrder: () => ({
      ...editor(),
      planningProductionOrder: order,
      planningDeadlineRule: {
        __typename: 'PlanningDeadlineRule',
        value: 'startOfDay',
        source: 'default',
      },
    }),
    PlanningSetProductionOrderDeadline: ({ input }) => ({
      planningSetProductionOrderDeadline: (input as { clear?: boolean }).clear
        ? { ...order, version: 9, deadlineDate: null }
        : { ...order, version: 8, deadlineTime: '13:00' },
    }),
  });
  renderShellAt(planningLinks.orders.order.edit({ plant, orderId }).href, shellModules, {
    fetch,
    companyScoped: true,
  });
  const user = userEvent.setup();
  const edit = await screen.findByRole('button', { name: 'Edit deadline for order PO-123' });
  expect(screen.getByText('Priority: 9 (read-only)')).toBeTruthy();
  await user.click(edit);
  await user.type(screen.getByLabelText(/Deadline time/), '13:00');
  await user.click(screen.getByRole('button', { name: 'Save deadline' }));
  await screen.findByText('2027-12-01 13:00');
  await user.click(edit);
  await user.click(screen.getByRole('button', { name: 'Clear deadline' }));
  await screen.findByText('No deadline');
  expect(
    seen.filter((r) => r.operationName === 'PlanningSetProductionOrderDeadline'),
  ).toMatchObject([
    {
      plant,
      variables: {
        input: {
          id: orderId,
          expectedVersion: 7,
          deadlineDate: '2027-12-01',
          deadlineTime: '13:00',
        },
      },
    },
    { plant, variables: { input: { id: orderId, expectedVersion: 8, clear: true } } },
  ]);
});

it.each(['preview=loading', 'line=40211-2'])(
  'NO1 keeps %s separate from live stock creation',
  async (search) => {
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: access,
      StockOrderAccess: access,
    });
    const href = planningLinks.orders.new({ plant }).href;
    const router = renderShellAt(`${href}?${search}`, shellModules, { fetch, companyScoped: true });
    const link = await screen.findByRole('link', { name: 'Open live stock order form' });
    expect(link.getAttribute('href')).toBe(
      planningLinks.orders.new({ plant }, { source: 'plant' }).href,
    );
    expect(seen.map((r) => r.operationName)).not.toContain('StockArticles');
    await userEvent.click(link);
    await screen.findByRole('button', { name: 'Create order' });
    await userEvent.type(screen.getByRole('textbox', { name: /^Quantity/ }), '17');
    // Memory history only runs blockers for push and replace. Revisit the Back destination.
    router.history.push(`${href}?${search}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Stay on page' }));
    expect(screen.getByDisplayValue('17')).toBeTruthy();
    router.history.push(`${href}?${search}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Leave page' }));
    await screen.findByRole('link', { name: 'Open live stock order form' });
  },
);

it('NO1 announces a recovered stock order before the planner continues', async () => {
  const key = `northmes.stock-order:${access().coreViewer.userId}:${plantId}`;
  sessionStorage.setItem(key, orderId);
  try {
    const { fetch } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: access,
      StockOrderAccess: access,
      PendingStockOrder: ({ id }) => ({
        planningProductionOrder: id === orderId ? { id, number: 'PO-99' } : null,
      }),
    });
    renderShellAt(planningLinks.orders.new({ plant }).href, shellModules, {
      fetch,
      companyScoped: true,
    });
    const confirm = await screen.findByRole('button', { name: 'Confirm and continue' });
    await waitFor(() =>
      expect(document.getElementById(politeRegionId)?.textContent).toBe('Order PO-99 was created.'),
    );
    expect(sessionStorage.getItem(key)).toBe(orderId);
    await userEvent.click(confirm);
    await screen.findByRole('link', { name: 'Open order PO-99' });
    expect(sessionStorage.getItem(key)).toBeNull();
  } finally {
    sessionStorage.removeItem(key);
  }
});

it('NO1 creates a stock order with priority and links to the confirmed plant order', async () => {
  const { fetch, seen } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: access,
    StockOrderAccess: access,
    StockArticles: () => ({
      coreRoutings: {
        edges: [{ node: { id: articleId, articleId, articleNumber: 'A1', articleName: 'Gear' } }],
        pageInfo: { hasNextPage: false },
      },
    }),
    PlanningCreateProductionOrder: ({ input }) => ({
      planningCreateProductionOrder: {
        id: (input as { id: string }).id,
        number: 'PO-123',
        version: 1,
      },
    }),
  });
  renderShellAt(planningLinks.orders.new({ plant }).href, shellModules, {
    fetch,
    companyScoped: true,
  });
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByRole('combobox', { name: /^Article/ }), articleId);
  await user.type(screen.getByRole('textbox', { name: /^Quantity/ }), '15');
  await user.type(screen.getByRole('textbox', { name: /^Deadline date/ }), '2027-12-01');
  await user.type(screen.getByRole('textbox', { name: /^Priority/ }), '9');
  await user.click(screen.getByRole('button', { name: 'Create order' }));
  const link = await screen.findByRole('link', { name: 'Open order PO-123' });
  const request = seen.find((r) => r.operationName === 'PlanningCreateProductionOrder');
  expect(request).toMatchObject({
    plant,
    variables: { input: { articleId, quantity: '15', deadlineDate: '2027-12-01', priority: 9 } },
  });
  assert(request);
  const { id } = request.variables.input as { id: string };
  expect(link.getAttribute('href')).toBe(
    planningLinks.orders.order({ plant, orderId: id }, { source: 'plant' }).href,
  );
});
