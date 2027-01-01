// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

// The slug matches the demo, but this plant was created independently.
const plant = 'acme/plant-a';
const orderId = '019a0000-0000-7000-8000-000000000002';

function open(href: string) {
  const { fetch, seen } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(['planning.productionOrder:read', 'planning.settings:manage'], []),
  });
  renderShellAt(href, shellModules, { fetch, companyScoped: true });
  return seen;
}

it.each([
  [planningLinks.board({ plant }).href, 'TimelineFrame'],
  [`${planningLinks.gantt({ plant }).href}?volume=pilot`, 'TimelineFrame'],
  [`${planningLinks.board({ plant }).href}?view=table`, 'PlantJobAccess'],
  [planningLinks.jobOrders({ plant }).href, 'PlantJobAccess'],
  [planningLinks.orders({ plant }).href, 'PlanningBoard'],
  [planningLinks.orders.order({ plant, orderId }).href, 'PlantOrderDetails'],
  [`${planningLinks.settings.rules({ plant }).href}?preview=g1`, 'PlanningSettings'],
  [`${planningLinks.settings.boardFields({ plant }).href}?preview=g1`, 'PlanningSettings'],
])('reads the current plant when opening %s', async (href, operationName) => {
  const seen = open(href);
  await waitFor(() => expect(seen).toContainEqual(expect.objectContaining({ operationName, plant })));
});

it.each([
  planningLinks.customerOrders({ plant }).href,
  planningLinks.customerOrders.new({ plant }).href,
  planningLinks.customerOrders.customerOrder({ plant, customerOrderId: '40211' }).href,
  planningLinks.stock({ plant }).href,
  planningLinks.stock.article({ plant, articleId: 'example' }).href,
  planningLinks.orders.new({ plant }).href,
  planningLinks.orders.order.edit({ plant, orderId }).href,
])('keeps example records and forms out of %s', async (href) => {
  open(href);
  expect(await screen.findByText('This page is available only in the demo plants.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Stock' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Customer orders' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Production orders' })).toBeTruthy();
});
