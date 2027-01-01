// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, assert, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

const plant = 'acme/plant-a';
const plantId = '019a0000-0000-7000-8000-00000000a1a0';
const articleId = '019a0000-0000-7000-8000-000000000003';
const permissions = [
  'planning.productionOrder:read',
  'planning.productionOrder:create',
  'core.routing:read',
  'core.article:read',
];
const access = () => viewer(permissions, [], { [plantId]: permissions });

it.each(['preview=loading', 'line=40211-2'])(
  'NO1 keeps %s separate from live stock creation',
  async (search) => {
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: access,
      StockOrderAccess: access,
    });
    const href = planningLinks.orders.new({ plant }).href;
    renderShellAt(`${href}?${search}`, shellModules, { fetch, companyScoped: true });
    const link = await screen.findByRole('link', { name: 'Open live stock order form' });
    expect(link.getAttribute('href')).toBe(href);
    expect(seen.map((r) => r.operationName)).not.toContain('StockArticles');
    await userEvent.click(link);
    await screen.findByRole('button', { name: 'Create order' });
  },
);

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
