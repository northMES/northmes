// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

it('ADR0091 shows the saved delay and offers Move only for the current draft placement', async () => {
  const access = viewer(
    [
      'planning.productionOrder:read',
      'planning.jobOrder:lock',
      'core.calendar:read',
      'core.equipment:read',
      'core.equipmentGroup:read',
      'core.routing:read',
    ],
    [],
  );
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    TimelineMachines: () => ({
      coreEquipmentList: { edges: [], pageInfo: { hasNextPage: false } },
    }),
    PlantJobPage: ({ draft }) => ({
      coreCalendars: [{ isDefault: true, timeZone: 'UTC' }],
      planningJobOrders: {
        totalCount: 4,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: ['STALE', 'OK', 'OK', 'OK'].map((status, index) => ({
          node: {
            id: `job-${index}`,
            displayNumber: `LIVE.${index + 1}`,
            name: 'Saw',
            sequence: 1,
            quantity: '3',
            productionOrderId: crypto.randomUUID(),
            status: 'planned',
            operation: { isLocked: index === 2 },
            equipmentId: draft ? 'saw' : null,
            setupStartAt: '2030-01-07T08:00:00Z',
            endAt: '2030-01-07T08:10:00Z',
            draftStatus: draft ? status : null,
            draftSplitQuantity: draft && index === 3 ? '2.125000' : null,
            softLock: null,
            productionOrder: { stockUnit: null, lateFacts: { delayS: 3600 } },
          },
        })),
      },
    }),
  });
  renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant' }).href,
    shellModules,
    api,
  );
  expect(await screen.findByRole('link', { name: 'Move LIVE.2' })).toBeTruthy();
  const split = within(screen.getByRole('row', { name: /LIVE\.4/ }));
  expect(split.getByText('My draft: split 2.125000 into a new job')).toBeTruthy();
  expect(split.queryByRole('link', { name: /^Move/ })).toBeNull();
  expect(split.getByText('Mon 7 Jan 08:10')).toBeTruthy();
  const locked = within(screen.getByRole('row', { name: /LIVE\.3/ }));
  expect(locked.getByText(/Hard lock/)).toBeTruthy();
  expect(locked.getByText('My draft')).toBeTruthy();
  expect(locked.queryByRole('link', { name: /^Move/ })).toBeNull();
  const row = within(screen.getByRole('row', { name: /LIVE\.1/ }));
  expect(row.queryByRole('link', { name: /^Move/ })).toBeNull();
  expect(row.getByText('My draft (STALE)')).toBeTruthy();
  expect(row.getByText('Assigned')).toBeTruthy();
  expect(row.getByText('Mon 7 Jan 08:00')).toBeTruthy();
  expect(row.getByText('Mon 7 Jan 08:10')).toBeTruthy();
  expect(row.getByText('Late by 1 h')).toBeTruthy();
  expect(row.getByRole('button', { name: 'Late facts for LIVE.1' })).toBeTruthy();
});
