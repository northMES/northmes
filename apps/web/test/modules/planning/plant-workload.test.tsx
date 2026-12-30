// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, Refusal, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

function openWorkload() {
  const permissions = [
    'planning.productionOrder:read',
    'core.calendar:read',
    'core.equipment:read',
  ];
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(permissions, []),
    PlantJobAccess: () => ({ ...viewer(permissions, []), planningBoardChanges: { cursor: '1' } }),
    WorkloadClock: () => ({
      planningWorkloadClock: { timeZone: 'UTC', productionDayStart: '06:00' },
    }),
    PlanningWorkload: () =>
      new Refusal({ message: 'Limit', extensions: { errorCode: 'planning.workload_limit' } }),
    WorkloadMachines: ({ after }) => ({
      coreEquipmentList: {
        edges: [{ node: { id: '1', code: 'Saw' } }],
        pageInfo: { endCursor: 'next', hasNextPage: !after },
      },
    }),
  });
  const path = planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', tab: 'workload' });
  renderShellAt(path.href, shellModules, { fetch: api.fetch });
  return userEvent.setup();
}

const spoken = () => document.getElementById('announcer-polite')?.textContent;

it('GT5 announces the current week again when This week is pressed twice', async () => {
  const user = openWorkload();
  const button = await screen.findByRole('button', { name: 'This week' });
  const dates = screen.getByText(/^\d{4}-\d\d-\d\d to /, { selector: 'span' }).textContent;
  await waitFor(() => expect(spoken()).toBe(dates));
  for (let press = 0; press < 2; press++) {
    await user.click(button);
    await waitFor(() => expect(spoken()).toBe(''));
    await waitFor(() => expect(spoken()).toBe(dates));
  }
});

it('GT5 announces each machine page through the shell when browsing workload', async () => {
  const user = openWorkload();
  await user.click(await screen.findByRole('button', { name: 'Browse machines' }));
  await waitFor(() => expect(spoken()).toBe('Machine page 1'));
  await user.click(screen.getByRole('button', { name: 'Next machines' }));
  await waitFor(() => expect(spoken()).toBe('Machine page 2'));
  await user.click(screen.getByRole('button', { name: 'Previous machines' }));
  await waitFor(() => expect(spoken()).toBe('Machine page 1'));
});
