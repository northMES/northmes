// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);
const plant = 'acme/plant-a';
const order = {
  id: 'order-41',
  number: 'PO41',
  quantity: '12.500000',
  stockUnit: 'METRE',
  article: null,
  deadlineDate: null,
  deadlineTime: null,
  priority: null,
  status: 'planned',
  lateFacts: null,
};

function open(permissions: string[] = []) {
  const access = viewer(['planning.productionOrder:read', ...permissions], []);
  const answer = () => ({
    ...access,
    planningProductionOrderList: {
      edges: [{ node: order }],
      totalCount: 1,
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  });
  const { fetch } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantProductionOrders: answer,
  });
  renderShellAt(planningLinks.orders({ plant }).href, shellModules, { fetch, companyScoped: true });
}

it('E07-S08 shows the recorded unit and order link without article or create access', async () => {
  open();
  await screen.findByRole('heading', { name: 'Production orders', level: 1 });
  const summary = await screen.findByRole('region', { name: 'Selected order' });
  expect(summary.textContent).toContain('Article not available to you');
  expect(summary.textContent).toMatch(/12[,.]5 m/);
  expect(within(summary).getByText('Planned')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'PO41' }).getAttribute('href')).toBe(
    planningLinks.orders.order({ plant, orderId: 'order-41' }, { source: 'plant' }).href,
  );
  expect(screen.queryByRole('link', { name: 'New production order' })).toBeNull();
});
