// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { MockedProvider } from '@apollo/client/testing/react';
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { SavedLateFacts } from '../../../src/modules/planning/screens/job-orders/job-orders-late-facts.tsx';
import { PlantOperationFacts } from '../../../src/modules/planning/screens/job-orders/plant-operation-facts.graphql.ts';
import { shellModules } from '../../../src/modules.ts';
import { politeRegionId, resetAnnouncements } from '../../../src/ui/lib/announce.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

function announced(message: string) {
  return waitFor(() => expect(document.getElementById(politeRegionId)?.textContent).toBe(message));
}

it('#86 keeps two open snapshots through an unrelated plant change and refreshes only the requested order', async () => {
  const permissions = ['planning.productionOrder:read'];
  const reads: string[] = [];
  let changed = false;
  const comparison = () => ({
    asOf: changed ? '2030-01-07T08:48:00Z' : '2030-01-07T08:42:00Z',
    deadlineAt: '2030-01-07T08:00:00Z',
    plannedEndAt: '2030-01-07T09:00:00Z',
    delayS: 3600,
  });
  const { fetch } = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(permissions, []),
    PlantJobAccess: () => ({ ...viewer(permissions, []), planningBoardChanges: { cursor: '1' } }),
    PlanningBoardChanges: ({ after }) => ({
      planningBoardChanges: {
        cursor: changed ? '2' : '1',
        changedJobOrderIds: changed && after === '1' ? ['job-C'] : [],
      },
    }),
    PlantJobPage: () => ({
      planningJobOrders: {
        totalCount: 3,
        pageInfo: {
          startCursor: null,
          endCursor: null,
          hasNextPage: false,
          hasPreviousPage: false,
        },
        edges: ['A', 'B', 'C'].map((id) => ({
          node: {
            id: `job-${id}`,
            productionOrderId: id,
            displayNumber: `${id}.10`,
            sequence: 10,
            name: changed && id === 'C' ? 'Updated saw' : 'Saw',
            status: 'planned',
            quantity: '1',
            equipmentId: null,
            setupStartAt: null,
            endAt: null,
            softLock: null,
            productionOrder: {
              number: id,
              stockUnit: null,
              deadlineDate: null,
              deadlineTime: null,
              lateFacts: comparison(),
            },
          },
        })),
      },
    }),
    PlantOperationFacts: ({ id }) => {
      reads.push(String(id));
      return {
        planningOrderLateDetails: {
          facts: {
            ...comparison(),
            deadlineRule: 'explicit',
            forwardFallback: false,
            fixedJobOrderIds: [],
            hardLockedJobOrderIds: id === 'A' ? ['job-A', 'off-page'] : [],
            softLocked: false,
            confirmedConflictKinds: [],
          },
          operations: [{ sequence: 10, waitWorkingS: 0, plannedRunS: 600 }],
        },
      };
    },
  });
  renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant' }).href,
    shellModules,
    { fetch },
  );
  const stamp = 'Mon 7 Jan 2030 08:42 (UTC), saved plan';
  for (const id of ['A', 'B']) {
    const name = `Late facts for ${id}.10`;
    await userEvent.click(await screen.findByRole('button', { name }));
    await within(screen.getByRole('region', { name })).findByText(stamp);
  }
  changed = true;
  await screen.findByText('Updated saw');
  expect(screen.getByText('Hard-locked jobs: 2 (including this job)')).toBeDefined();
  expect(screen.getByText('Hard-locked jobs: 0')).toBeDefined();
  expect(screen.getAllByText(stamp)).toHaveLength(2);
  expect(screen.getAllByText('Saved snapshot. Refresh to see later changes.')).toHaveLength(2);
  expect(reads).toEqual(['A', 'B']);
  resetAnnouncements();
  await userEvent.click(screen.getByRole('button', { name: 'Refresh late facts for A.10' }));
  await within(screen.getByRole('region', { name: 'Late facts for A.10' })).findByText(
    'Mon 7 Jan 2030 08:48 (UTC), saved plan',
  );
  expect(
    within(screen.getByRole('region', { name: 'Late facts for B.10' })).getByText(stamp),
  ).toBeDefined();
  expect(reads).toEqual(['A', 'B', 'A']);
  await announced('A.10: Late facts refreshed.');
});
const expanded = (
  <SavedLateFacts job="A.10" orderNumber="A" id="facts" zone="UTC" orderId="order" jobId="job" />
);

it('#86 keeps a failed detail read distinct from no confirmed conflicts', async () => {
  render(
    <MockedProvider
      mocks={[
        {
          request: { query: PlantOperationFacts, variables: { id: 'order' } },
          error: new Error('Internal transport failure'),
        },
      ]}
    >
      {expanded}
    </MockedProvider>,
  );
  const failure = 'Operation details unavailable. Select Refresh to try again.';
  await announced('A.10: Loading operation times…');
  await within(screen.getByRole('region')).findByText(failure);
  await announced(`A.10: ${failure}`);
  expect(screen.queryByText('Confirmed at save: None')).toBeNull();
});

it('#86 distinguishes missing times from zero wait and names saved conflicts and fixed work', async () => {
  const facts = {
    asOf: '2030-01-07T08:42:00.000Z',
    deadlineAt: '2030-01-07T08:00:00.000Z',
    deadlineRule: 'explicit',
    plannedEndAt: '2030-01-07T09:00:00.000Z',
    delayS: 3600,
    forwardFallback: false,
    fixedJobOrderIds: ['job'],
    hardLockedJobOrderIds: ['other-operation'],
    softLocked: true,
    confirmedConflictKinds: ['OVERLAP'],
  };
  const operations = [
    { sequence: 10, waitWorkingS: 0, plannedRunS: 7200 },
    { sequence: 20, waitWorkingS: 1500, plannedRunS: 600 },
    { sequence: 30, waitWorkingS: null, plannedRunS: null },
  ];
  const { rerender } = render(
    <MockedProvider
      mocks={[
        {
          request: { query: PlantOperationFacts, variables: { id: 'order' } },
          result: { data: { planningOrderLateDetails: { facts, operations } } },
        },
        {
          request: { query: PlantOperationFacts, variables: { id: 'order' } },
          result: {
            data: {
              planningOrderLateDetails: {
                facts: {
                  ...facts,
                  asOf: '2030-01-07T08:48:00.000Z',
                  deadlineAt: '2030-01-07T12:00:00.000Z',
                  delayS: 0,
                },
                operations,
              },
            },
          },
        },
      ]}
    >
      <div key="first">{expanded}</div>
    </MockedProvider>,
  );
  expect(within(screen.getByRole('region')).getByText('Loading operation times…')).toBeDefined();
  expect(await screen.findByText('Operation 10: wait 0 min, run time 2 h')).toBeDefined();
  expect(screen.getByText('Mon 7 Jan 2030 08:42 (UTC), saved plan')).toBeDefined();
  expect(screen.getByText('Order A is late by 1 h')).toBeDefined();
  expect(screen.getByText('Operation 20: wait 25 min, run time 10 min')).toBeDefined();
  expect(screen.getByText('Operation 30: wait Unknown, run time Unknown')).toBeDefined();
  expect(screen.getByText('Confirmed at save: Overlap')).toBeDefined();
  expect(screen.getByText('Fixed jobs: 1 (including this job)')).toBeDefined();
  expect(screen.getByText('Hard-locked jobs: 1 (excluding this job)')).toBeDefined();
  expect(screen.getByText('Planner reservation: Yes')).toBeDefined();
  // A planner changed the deadline between opening this row and reopening it.
  rerender(
    <MockedProvider>
      <div key="second">{expanded}</div>
    </MockedProvider>,
  );
  expect(await screen.findByText('Order A is no longer late')).toBeDefined();
  expect(screen.getByText('Mon 7 Jan 2030 08:48 (UTC), saved plan')).toBeDefined();
  expect(screen.queryByText('Order A is late by 1 h')).toBeNull();
});
