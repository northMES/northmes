// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);
const href = planningLinks.orders.order(
  { plant: 'plant-a', orderId: crypto.randomUUID() },
  { source: 'plant' },
).href;
function open(path: string, errorCode?: string, delayS: number | null = null, editable = false) {
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(['planning.productionOrder:read'], []),
  });
  return renderShellAt(path, shellModules, {
    fetch: async (url, init) => {
      const { operationName, variables } = JSON.parse(String(init?.body));
      if (operationName === 'PlanningOrderLinks') {
        const second = variables.after === 'cursor-links';
        const number = variables.parents
          ? variables.search === 'X'
            ? 'X1'
            : 'NEW'
          : second
            ? 'NEXT'
            : 'LEAF';
        const id =
          number === 'NEW'
            ? second
              ? '019a0000-0000-7000-8000-000000000002'
              : '019a0000-0000-7000-8000-000000000001'
            : number === 'LEAF'
              ? 'child'
              : number;
        return new Response(
          JSON.stringify({
            data: {
              planningOrderLinks: {
                edges: [{ node: { id, number } }],
                pageInfo: { endCursor: 'cursor-links', hasNextPage: !second },
              },
            },
          }),
          { headers: { 'content-type': 'application/graphql-response+json' } },
        );
      }
      if (operationName !== 'PlantOrderDetails') return api.fetch(url, init);
      const second = variables.after === 'cursor-one';
      const data = {
        coreViewer: {
          plantPermissions: editable
            ? ['planning.productionOrder:read', 'planning.productionOrder:update']
            : ['planning.productionOrder:read'],
        },
        planningProductionOrder: {
          version: 3,
          parentOrder: { id: 'parent', number: 'ROOT' },
          id: variables.id,
          number: 'LIVE',
          stockUnit: 'METRE',
          lateFacts: { delayS },
          quantity: '3',
          article: null,
          status: 'released',
          deadlineDate: null,
          deadlineTime: null,
          priority: null,
          routingSnapshotStatus: 'recorded',
        },
        planningDeadlineRule: { value: 'startOfDay', source: 'default' },
        planningJobOrders: {
          edges: [
            {
              node: {
                id: 'job',
                displayNumber: second ? 'LIVE.26' : 'LIVE.1',
                name: 'Saw',
                quantity: '3',
                operationStatus: 'registered',
                operation: { isLocked: second },
                status: 'planned',
                equipmentId: null,
                cycleTimeEntry: { value: 1, unit: 'SECOND' },
              },
            },
          ],
          pageInfo: {
            endCursor: 'cursor-one',
            startCursor: 'cursor-two',
            hasNextPage: !second,
            hasPreviousPage: second,
          },
        },
      };
      const errors = errorCode
        ? [
            {
              path: ['planningProductionOrder', 'article'],
              message: 'Article unavailable',
              extensions: { errorCode },
            },
          ]
        : undefined;
      return new Response(JSON.stringify({ data, errors }), {
        headers: { 'content-type': 'application/graphql-response+json' },
      });
    },
  });
}
it('DR7 a reader can follow parent and child links but cannot change them', async () => {
  open(href);
  for (const [number, orderId] of [
    ['ROOT', 'parent'],
    ['LEAF', 'child'],
  ] as const) {
    const link = await screen.findByRole('link', { name: `${number} (${orderId})` });
    expect(link.getAttribute('href')).toBe(
      planningLinks.orders.order({ plant: 'plant-a', orderId }, { source: 'plant' }).href,
    );
  }
  expect(screen.queryByRole('combobox', { name: 'Parent order' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Unlink parent' })).toBeNull();
});
it('DR7 distinguishes identical parent numbers on separate pages and keeps the label on return', async () => {
  open(href, undefined, null, true);
  const user = userEvent.setup();
  const first = 'NEW (019a0000-0000-7000-8000-000000000001)';
  const second = 'NEW (019a0000-0000-7000-8000-000000000002)';
  await screen.findByRole('option', { name: first });
  await user.click(screen.getByRole('button', { name: 'Next parents' }));
  await screen.findByRole('option', { name: second });
  expect(screen.queryByRole('option', { name: first })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Previous parents' }));
  await screen.findByRole('option', { name: first });
});
it('DR7 pages children independently of jobs and searches new parents by number', async () => {
  open(href, undefined, null, true);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Next children' }));
  await screen.findByRole('link', { name: 'NEXT (NEXT)' });
  await user.click(screen.getByRole('button', { name: 'Next jobs' }));
  await screen.findByText('LIVE.26');
  screen.getByRole('link', { name: 'NEXT (NEXT)' });
  await user.click(screen.getByRole('button', { name: 'Previous children' }));
  await screen.findByRole('link', { name: 'LEAF (child)' });
  await user.type(screen.getByRole('searchbox', { name: 'Search parent orders' }), 'X');
  await screen.findByRole('option', { name: 'X1 (X1)' });
  expect(screen.getByText('Search parent orders', { selector: 'label' })).toHaveProperty(
    'control',
    screen.getByRole('searchbox', { name: 'Search parent orders' }),
  );
  expect(screen.queryByRole('option', { name: /^NEW / })).toBeNull();
});
it('keeps the released jobs page when reopening a copied link', async () => {
  const user = userEvent.setup();
  const router = open(href);
  await user.click(await screen.findByRole('button', { name: 'Next jobs' }));
  await screen.findByText('LIVE.26');
  const copied = router.state.location.href;
  cleanup();
  open(copied);
  await screen.findByText('Page 2');
  await screen.findByText('LIVE.26');
  expect(screen.getByText('Hard lock')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Previous jobs' }));
  await screen.findByText('LIVE.1');
});
it('keeps the jobs visible when article permission is missing', async () => {
  open(href, 'core.forbidden');
  await screen.findByText('Article not available to you');
  screen.getByText('No priority');
  await screen.findByText('LIVE.1');
  expect(screen.getAllByText('3 m')).toHaveLength(2);
  screen.getByText('Unknown');
});
it('distinguishes a late saved plan from an on-time one', async () => {
  open(href, undefined, 3600);
  await screen.findByText('Late by 1 h');
  cleanup();
  open(href, undefined, 0);
  await screen.findByText('On time');
});
it('#1110 shows a positive delay shorter than one second', async () => {
  open(href, undefined, 0.001);
  await screen.findByText('Late by less than 1 second');
});
it('offers a retry when resolving the article fails unexpectedly', async () => {
  open(href, 'core.internal');
  await screen.findByText('Could not load the order');
  expect(screen.queryByText('Article not available to you')).toBeNull();
});
