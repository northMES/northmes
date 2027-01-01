// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, Refusal, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

const plant = 'acme/plant-a';
const customerOrderId = crypto.randomUUID();
const buyer = { id: crypto.randomUUID(), code: 'C1', name: 'Buyer' };
const article = { id: crypto.randomUUID(), code: 'A1', name: 'Plate', stockUnit: 'PIECE' };
function choices(node: unknown) {
  return {
    edges: [{ node }],
    pageInfo: { hasPreviousPage: false, hasNextPage: false, startCursor: null, endCursor: null },
  };
}

function open() {
  const replacement = companies();
  replacement.coreCompanies[0].plants[0].id = crypto.randomUUID();
  let directory = companies();
  const { fetch, seen } = fakeApi(
    {
      CoreCompanies: () => directory,
      CoreViewer: () =>
        viewer(
          ['planning.customerOrder:read', 'core.customer:read', 'core.article:read'],
          ['planning.customerOrder:create'],
        ),
      OrderBuyers: () => ({ coreCustomers: choices(buyer) }),
      OrderArticles: () => ({ coreArticles: choices(article) }),
      PlanningCreateCustomerOrder: () => ({
        planningCreateCustomerOrder: { id: customerOrderId, number: 'CO-12', version: 1 },
      }),
      PlanningCreateCustomerOrderLine: () =>
        new Refusal({ message: 'Line refused', extensions: { code: 'CONFLICT' } }),
    },
    () => directory,
  );
  renderShellAt(planningLinks.customerOrders.new({ plant }).href, shellModules, {
    fetch,
    companyScoped: true,
  });
  return {
    seen,
    async pause() {
      directory = replacement;
      window.dispatchEvent(new Event('online'));
      await screen.findByText(/Editing is paused/);
    },
    async omitPlant() {
      directory = companies();
      directory.coreCompanies[0].plants.shift();
      await userEvent.click(await screen.findByRole('button', { name: 'Retry plant formats' }));
      await screen.findByRole('button', { name: 'Retry plant formats' });
    },
    async retry(target: 'original' | 'replacement' = 'original') {
      directory = target === 'original' ? companies() : replacement;
      await userEvent.click(await screen.findByRole('button', { name: 'Retry plant formats' }));
      await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
    },
  };
}

it('E07-S02 keeps the draft and saved header retry when verification restores the plant', async () => {
  const { pause, omitPlant, retry, seen } = open();
  await userEvent.selectOptions(await screen.findByLabelText('Customer'), buyer.id);
  await userEvent.selectOptions(await screen.findByLabelText('Article'), article.id);
  await userEvent.type(screen.getByLabelText('Order number'), 'CO-12');
  await userEvent.type(screen.getByLabelText('Quantity'), '14');
  await userEvent.type(screen.getByLabelText('Wanted date'), '2028-04-04');
  await userEvent.click(screen.getByRole('button', { name: 'Create customer order' }));
  const form = screen.getByLabelText('Quantity').closest('form');
  if (!form) throw new Error('Missing customer order form');
  await screen.findByRole('button', { name: 'Retry line' });
  const requests = seen.length;
  await pause();
  await omitPlant();
  fireEvent.submit(form);
  await retry();
  expect(screen.getByDisplayValue('14')).toBe(screen.getByLabelText('Quantity'));
  expect(screen.getByRole('link', { name: 'Open saved order' }).getAttribute('href')).toBe(
    planningLinks.customerOrders.customerOrder({ plant, customerOrderId }).href,
  );
  expect(seen.slice(requests).map((r) => r.operationName)).toEqual([
    'CoreCompanies',
    'CoreCompanies',
  ]);
  await userEvent.click(screen.getByRole('button', { name: 'Retry line' }));
  const lines = seen.filter((r) => r.operationName === 'PlanningCreateCustomerOrderLine');
  expect(lines).toHaveLength(2);
  expect(lines[1]?.variables).toEqual(lines[0]?.variables);
  expect(seen.filter((r) => r.operationName === 'PlanningCreateCustomerOrder')).toHaveLength(1);
});

it('E07-S02 discards an unsaved order when another plant takes the same address', async () => {
  const { pause, retry, seen } = open();
  await screen.findByLabelText('Customer');
  await userEvent.type(screen.getByLabelText('Order number'), 'CO-12');
  await pause();
  await retry('replacement');
  await screen.findByLabelText('Customer');
  expect(seen.filter((r) => r.operationName === 'OrderBuyers')).toHaveLength(2);
  expect(screen.queryByDisplayValue('CO-12')).toBeNull();
});
