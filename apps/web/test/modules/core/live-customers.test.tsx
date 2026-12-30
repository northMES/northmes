// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { act, cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CoreCustomer } from '../../../src/modules/core/customer.graphql.ts';
import { CoreCustomerByCode } from '../../../src/modules/core/screens/customer/customer-by-code.graphql.ts';
import { CoreUpdateCustomer } from '../../../src/modules/core/screens/edit-customer/update-customer.graphql.ts';
import { viewerQuery } from './access-fixtures.ts';
import { holdRequests, plant, renderCoreAt } from './core-app.tsx';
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
      coreLinks.customers.customer({ plant, customerId: 'P-1' }).href,
      [
        viewerQuery(rights, company ? rights : []),
        {
          request: { query: CoreCustomerByCode, variables: { code: 'P-1' } },
          result: { data: { coreCustomerByCode: buyer } },
        },
      ],
      { customersSource: null },
    );
    await screen.findByRole('heading', { name: 'Valve works', level: 1 });
    expect(screen.queryByText('Customer order lines')).toBeNull();
    expect(Boolean(screen.queryByRole('button', { name: 'Archive' }))).toBe(company);
    expect(Boolean(screen.queryByRole('link', { name: 'Edit' }))).toBe(company);
  },
);
