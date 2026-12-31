// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, Refusal, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

function openWorkload(week?: string) {
  const permissions = [
    'planning.productionOrder:read',
    'core.calendar:read',
    'core.equipment:read',
  ];
  const row = {
    equipmentId: '1',
    equipment: 'Saw',
    label: '2026-10-24',
    availableS: 7200,
    loadedS: 88884,
    setupS: 60,
    runS: 88824,
    freeS: 0,
    utilizationPermille: 12345,
    overloadS: 81684,
  };
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(permissions, []),
    PlantJobAccess: () => ({ ...viewer(permissions, []), planningBoardChanges: { cursor: '1' } }),
    WorkloadClock: () => ({
      planningWorkloadClock: { timeZone: 'Europe/Stockholm', productionDayStart: '06:00' },
    }),
    PlanningWorkload: () =>
      week
        ? {
            planningWorkload: [
              row,
              { ...row, label: '2026-10-25', availableS: 0, utilizationPermille: null },
            ],
          }
        : new Refusal({ message: 'Limit', extensions: { errorCode: 'planning.workload_limit' } }),
    WorkloadMachines: ({ after }) => ({
      coreEquipmentList: {
        edges: [{ node: { id: '1', code: 'Saw' } }],
        pageInfo: { endCursor: 'next', hasNextPage: !after },
      },
    }),
  });
  const path = planningLinks.jobOrders(
    { plant: 'plant-a' },
    { source: 'plant', tab: 'workload', ...(week && { week }) },
  );
  const router = renderShellAt(path.href, shellModules, {
    fetch: async (url, init) => {
      const response = await api.fetch(url, init);
      if (!week || !String(url).includes('/web/modules?')) return response;
      const data = await response.json();
      data.plant.timeZone = 'Europe/Stockholm';
      data.plant.presentation = {
        dateFormat: 'dmyDot',
        hourCycle: 'h12',
        numberFormat: 'pointComma',
      };
      return Response.json(data);
    },
  });
  return { user: userEvent.setup(), router, seen: api.seen };
}

const spoken = () => document.getElementById('announcer-polite')?.textContent;

it('E06-S13 formats saved workload in plant time and keeps ISO week links and DST bounds', async () => {
  const { user, router, seen } = openWorkload('2026-10-19');
  await screen.findByText('Closed');
  screen.getByText('19.10.2026 to 25.10.2026', { selector: 'span' });
  await waitFor(() => expect(spoken()).toBe('19.10.2026 to 25.10.2026'));
  screen.getByText(/Production days start at 6:00 am in Europe\/Stockholm/);
  screen.getByRole('row', { name: /24\.10\.2026 Saw 2 h 24 h 41 min 24 s .*1\.234,5 %/ });
  screen.getByRole('row', { name: /25\.10\.2026 Saw .*Closed/ });
  expect(seen.find((request) => request.operationName === 'PlanningWorkload')?.variables).toEqual({
    from: '2026-10-19T04:00:00.000Z',
    to: '2026-10-26T05:00:00.000Z',
    equipmentIds: null,
  });
  await user.click(screen.getByRole('button', { name: 'Next week' }));
  await screen.findByText('26.10.2026 to 01.11.2026', { selector: 'span' });
  expect(router.state.location.href).toContain('week=2026-10-26');
});

it('GT5 announces the current week again when This week is pressed twice', async () => {
  const { user } = openWorkload();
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
  const { user } = openWorkload();
  await user.click(await screen.findByRole('button', { name: 'Browse machines' }));
  await waitFor(() => expect(spoken()).toBe('Machine page 1'));
  await user.click(screen.getByRole('button', { name: 'Next machines' }));
  await waitFor(() => expect(spoken()).toBe('Machine page 2'));
  await user.click(screen.getByRole('button', { name: 'Previous machines' }));
  await waitFor(() => expect(spoken()).toBe('Machine page 1'));
});
