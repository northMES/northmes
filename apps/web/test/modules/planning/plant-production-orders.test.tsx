// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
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

function open(
  permissions: string[] = [],
  page?: (after: unknown) => unknown,
  search = '',
  laterPermissions = permissions,
) {
  const access = viewer(['planning.productionOrder:read', ...permissions], []);
  const answer = ({ after }: Record<string, unknown>) => ({
    ...(after ? viewer(['planning.productionOrder:read', ...laterPermissions], []) : access),
    planningProductionOrderList: page
      ? page(after)
      : {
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
  renderShellAt(planningLinks.orders({ plant }).href + search, shellModules, {
    fetch,
    companyScoped: true,
  });
}

it('announces an unavailable selection and filtered count through the shell', async () => {
  open([], undefined, '?order=missing');
  const message = 'The selected order is unavailable in this list.';
  const spoken = () => document.getElementById(politeRegionId)?.textContent;
  const notice = await screen.findByText(message, { selector: 'p' });
  await waitFor(() => expect(spoken()).toBe(message));
  expect(notice.hasAttribute('role')).toBe(false);
  await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
  const count = await screen.findByText('0 production orders', { selector: 'p' });
  await waitFor(() => expect(spoken()).toBe('0 production orders'));
  expect(count.hasAttribute('aria-live')).toBe(false);
});

it('E07-S08 opens the page containing a shared order even without a page number', async () => {
  open(
    [],
    () => ({
      edges: Array.from({ length: 13 }, (_, index) => ({
        node: { ...order, id: `po-${100 + index}`, number: `PO${100 + index}` },
      })),
      totalCount: 13,
      pageInfo: { hasNextPage: false, endCursor: null },
    }),
    '?order=po-112',
  );
  await screen.findByRole('link', { name: 'PO112' });
  expect(screen.queryByRole('link', { name: 'PO100' })).toBeNull();
});

it('E07-S08 filters and sorts overnight deadlines by their resolved plant day', async () => {
  const due = (number: string, date: string, hour: string) => ({
    node: {
      ...order,
      id: number,
      number,
      deadlineDate: date,
      lateFacts: {
        asOf: '2027-01-05T00:00:00Z',
        deadlineAt: `2027-01-05T${hour}:00:00Z`,
        late: false,
        delayS: null,
        plannedEndAt: null,
      },
    },
  });
  open(
    [],
    () => ({
      edges: [due('Night', '2027-01-04', '06'), due('Early', '2027-01-05', '01')],
      totalCount: 2,
      pageInfo: { hasNextPage: false, endCursor: null },
    }),
    '?sort=deadline',
  );
  await screen.findByRole('link', { name: 'Night' });
  const table = within(screen.getByRole('table', { name: 'Production orders' }));
  const numbers = () => table.getAllByRole('link').map((link) => link.textContent);
  expect(numbers()).toEqual(['Early', 'Night']);
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Deadline' }), 'today');
  expect(numbers()).toEqual(['Early', 'Night']);
});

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

it('E07-S08 filters and previews across cursor pages, keeping the complete count', async () => {
  const first = Array.from({ length: 12 }, (_, i) => ({
    node: { ...order, id: `first-${i}`, number: `A${i}` },
  }));
  const last = {
    ...order,
    number: 'Z42',
    status: 'released',
    article: { id: 'pin', code: 'HP-12', name: 'Hinge pin' },
    lateFacts: {
      late: true,
      delayS: 120,
      asOf: '2027-01-03T10:00:00Z',
      plannedEndAt: '2027-01-03T10:02:00Z',
      deadlineAt: '2027-01-03T10:00:00Z',
    },
  };
  open(['core.article:read', 'core.routing:read', 'planning.productionOrder:create'], (after) => ({
    edges: after === 'second' ? [{ node: last }] : first,
    totalCount: 13,
    pageInfo: { hasNextPage: !after, endCursor: after ? null : 'second' },
  }));
  await screen.findByText(/13 production orders, 1 late/, { selector: 'p' });
  expect(screen.getByRole('link', { name: 'New production order' }).getAttribute('href')).toBe(
    planningLinks.orders.new({ plant }, { source: 'plant' }).href,
  );
  expect(screen.queryByRole('link', { name: 'Z42' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByRole('link', { name: 'Z42' });
  await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
  await screen.findByText(/1 production order, 1 late/, { selector: 'p' });
  const preview = screen.getByRole('button', { name: 'Preview order Z42' });
  await userEvent.click(preview);
  const summary = screen.getByRole('region', { name: 'Selected order' });
  expect(summary.textContent).toContain('Hinge pin');
  expect(summary.contains(document.activeElement)).toBe(true);
  await userEvent.click(within(summary).getByRole('button', { name: 'Back to list' }));
  expect(document.activeElement).toBe(preview);
});

it('rejects earlier article rows if access changes between pages', async () => {
  open(
    ['core.article:read'],
    (after) => ({
      edges: [
        {
          node: after
            ? order
            : { ...order, id: 'old', article: { id: 'pin', code: 'HP-12', name: 'Hinge pin' } },
        },
      ],
      totalCount: 2,
      pageInfo: { hasNextPage: !after, endCursor: after ? null : 'second' },
    }),
    '',
    [],
  );
  await screen.findByRole('button', { name: 'Try again' });
  expect(screen.queryByText('Hinge pin')).toBeNull();
});

it('keeps an unresolved shift out of overdue orders', async () => {
  open([], () => ({
    edges: [
      {
        node: {
          ...order,
          deadlineDate: '2026-01-03',
          lateFacts: {
            asOf: '2027-01-03T11:00:00Z',
            deadlineAt: null,
            late: null,
            delayS: null,
            plannedEndAt: null,
          },
        },
      },
    ],
    totalCount: 1,
    pageInfo: { hasNextPage: false, endCursor: null },
  }));
  await screen.findByRole('link', { name: 'PO41' });
  expect(within(screen.getByRole('table')).queryByText('Overdue')).toBeNull();
});

it('advances the server clock while the list stays open', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  try {
    open([], () => ({
      edges: [
        {
          node: {
            ...order,
            deadlineDate: '2027-01-03',
            lateFacts: {
              asOf: '2027-01-03T11:00:00Z',
              deadlineAt: '2027-01-03T11:01:00Z',
              late: null,
              delayS: null,
              plannedEndAt: null,
            },
          },
        },
      ],
      totalCount: 1,
      pageInfo: { hasNextPage: false, endCursor: null },
    }));
    await screen.findByRole('link', { name: 'PO41' });
    clock.mockReturnValue(now + 61000);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Deadline' }), 'overdue');
    await within(screen.getByRole('table')).findByText('Overdue');
  } finally {
    clock.mockRestore();
  }
});

it('E07-S08 offers a retry instead of showing an incomplete order list', async () => {
  let reads = 0;
  open([], () => ({
    edges: [{ node: order }],
    totalCount: ++reads === 1 ? 2 : 1,
    pageInfo: { hasNextPage: false, endCursor: null },
  }));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.queryByRole('link', { name: 'PO41' })).toBeNull();
  await userEvent.click(retry);
  await screen.findByRole('link', { name: 'PO41' });
});

it('E07-S08 sorts a rule-based deadline by its resolved plant time', async () => {
  const due = { ...order, deadlineDate: '2027-01-03' };
  const facts = { asOf: '2027-01-03T11:00:00Z', late: null, delayS: null, plannedEndAt: null };
  open([], () => ({
    edges: [
      { node: { ...due, lateFacts: { ...facts, deadlineAt: '2027-01-03T20:00:00Z' } } },
      {
        node: {
          ...due,
          id: 'order-42',
          number: 'PO42',
          deadlineTime: '10:00',
          lateFacts: { ...facts, deadlineAt: '2027-01-03T09:00:00Z' },
        },
      },
    ],
    totalCount: 2,
    pageInfo: { hasNextPage: false, endCursor: null },
  }));
  await screen.findByRole('link', { name: 'PO42' });
  await userEvent.click(
    within(screen.getByRole('columnheader', { name: /Deadline/ })).getByRole('button'),
  );
  expect(screen.getByRole('region', { name: 'Selected order' }).textContent).toContain('PO42');
});
