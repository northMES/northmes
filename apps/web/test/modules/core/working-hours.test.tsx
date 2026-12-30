// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CalendarMachines } from '../../../src/modules/core/screens/calendars/calendar-machines.graphql.ts';
import { WorkingHours } from '../../../src/modules/core/screens/calendars/working-hours.graphql.ts';
import { forbiddenError } from './access-fixtures.ts';
import { plant, renderCoreAt } from './core-app.tsx';

afterEach(cleanup);
const url = coreLinks.settings.calendars({ plant }, { source: 'plant', view: 'hours' }).href;
const request = { query: WorkingHours };

it('CA1 refuses direct calendar access without calendar read permission', async () => {
  renderCoreAt(url, [{ request, result: { errors: [forbiddenError(['coreCalendars'])] } }]);
  expect(
    await screen.findByRole('heading', {
      name: 'You need the permission to read calendars at this plant',
    }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'New calendar' })).toBeNull();
});

it('CA1 shows read-only shifts and assignments without offering calendar or machine changes', async () => {
  renderCoreAt(url, [
    {
      request,
      result: {
        data: {
          coreViewer: { plantPermissions: ['core.calendar:read', 'core.equipment:read'] },
          coreCalendars: [
            {
              id: 'plant',
              name: 'Days',
              isDefault: true,
              timeZone: 'UTC',
              productionDayStart: '06:00',
              versions: [
                {
                  id: 'version',
                  effectiveFrom: '2099-01-05',
                  version: 2,
                  frozen: false,
                  weekRule: 'anchored',
                  weeksJson: '[[{"isoWeekday":1,"start":"08:00","end":"16:00","breaks":[]}]]',
                },
              ],
            },
          ],
        },
      },
    },
    {
      request: { query: CalendarMachines },
      result: {
        data: {
          coreEquipmentList: {
            pageInfo: { hasNextPage: false, endCursor: null },
            edges: [
              { node: { id: 'mill', code: 'M', name: 'Mill', version: 2, calendarId: null } },
            ],
          },
        },
      },
    },
  ]);
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByLabelText('Machine'), 'mill');
  expect(await screen.findByText('Current calendar: Plant default (Days)')).toBeTruthy();
  expect(screen.getByText(/08:00 to 16:00/)).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: /New calendar|New version|Edit version|Save assignment/ }),
  ).toBeNull();
});
