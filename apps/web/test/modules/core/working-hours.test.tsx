// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CalendarMachines } from '../../../src/modules/core/screens/calendars/calendar-machines.graphql.ts';
import { CoreUpdateCalendarVersion } from '../../../src/modules/core/screens/calendars/update-calendar-version.graphql.ts';
import { WorkingHours } from '../../../src/modules/core/screens/calendars/working-hours.graphql.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
import { forbiddenError } from './access-fixtures.ts';
import { holdRequests, plant, renderCoreAt } from './core-app.tsx';

afterEach(cleanup);
const url = coreLinks.settings.calendars({ plant }, { source: 'plant', view: 'hours' }).href;
const request = { query: WorkingHours };

it('E05-S15 returns from a missing live calendar to saved working hours through both links', async () => {
  const detail = coreLinks.settings.calendars.calendar({ plant, calendarId: 'Missing' }).href;
  renderCoreAt(`${detail}?source=plant`, [hours()], { topBar: render(<header />).container });
  const back = await screen.findByRole('link', { name: 'Back to Calendars' });
  expect(back.getAttribute('href')).toBe('/plant-a/settings/calendars?source=plant&view=hours');
  expect(screen.getByRole('link', { name: 'Calendars' }).getAttribute('href')).toBe(
    '/plant-a/settings/calendars?source=plant&view=hours',
  );
});

it.each([
  coreLinks.settings.calendars({ plant }).href,
  coreLinks.settings.calendars.calendar({ plant, calendarId: 'Days' }).href,
])('E06-S09 CA1 opens saved hours with a link to exceptions at %s', async (href) => {
  renderCoreAt(href, [hours()], { examples: false });
  expect(await screen.findByText('Days (plant default)')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Plant exceptions' }).getAttribute('href')).toBe(
    coreLinks.settings.calendars({ plant }, { source: 'plant' }).href,
  );
  expect(screen.queryByRole('button', { name: 'Edit version' })).toBeNull();
});

it.each([
  coreLinks.settings.calendars({ plant }).href,
  coreLinks.settings.calendars.calendar({ plant, calendarId: 'Days' }).href,
  url,
])('E06-S09 CA1 requires a manager to leave preview before editing %s', async (href) => {
  renderCoreAt(
    `${href}${href.includes('?') ? '&' : '?'}preview=empty`,
    [hours('core.calendar:manage')],
    { examples: false },
  );
  const open = await screen.findByRole('link', { name: 'Open live data' });
  expect(open.getAttribute('href')).toBe(href);
  expect(screen.queryByRole('button', { name: 'Edit version' })).toBeNull();
  await userEvent.click(open);
  await screen.findByRole('button', { name: 'Edit version' });
});

it('CA1 refuses direct calendar access without calendar read permission', async () => {
  renderCoreAt(url, [{ request, result: { errors: [forbiddenError(['coreCalendars'])] } }]);
  expect(
    await screen.findByRole('heading', {
      name: 'You need the permission to read calendars at this plant',
    }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'New calendar' })).toBeNull();
});

function hours(...plantPermissions: string[]) {
  return {
    request,
    result: {
      data: {
        coreViewer: { plantPermissions: ['core.calendar:read', ...plantPermissions] },
        coreCalendars: [
          {
            id: 'plant',
            name: 'Days',
            isDefault: true,
            timeZone: 'UTC',
            productionDayStart: '06:00',
            versions: [
              {
                id: '01999999-9999-7999-8999-999999999999',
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
  };
}

async function announced(message: string) {
  await waitFor(() => expect(document.getElementById(politeRegionId)?.textContent).toBe(message));
}

it('E06-S09 CA1 hides Calendars and Plant exceptions while editing and until the version save finishes', async () => {
  const held = holdRequests((operation) => operation.operationName === 'CoreUpdateCalendarVersion');
  const saved = hours('core.calendar:manage');
  renderCoreAt(
    coreLinks.settings.calendars.calendar({ plant, calendarId: 'Days' }).href,
    [
      saved,
      {
        request: { query: CoreUpdateCalendarVersion, variables: () => true },
        result: {
          data: {
            coreUpdateCalendarVersion: { id: '01999999-9999-7999-8999-999999999999', version: 3 },
          },
        },
      },
      saved,
    ],
    { examples: false, hold: held.link, topBar: render(<header />).container },
  );
  const user = userEvent.setup();
  const exceptions = { name: 'Plant exceptions' };
  const calendars = { name: 'Calendars', exact: true };
  await screen.findByRole('link', exceptions);
  expect(screen.getByRole('link', calendars)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Edit version' }));
  const save = await screen.findByRole('button', { name: 'Save working hours' });
  expect(screen.queryByRole('link', exceptions)).toBeNull();
  expect(screen.queryByRole('link', calendars)).toBeNull();
  await user.click(save);
  await screen.findByRole('button', { name: 'Save working hours', busy: true });
  expect(screen.queryByRole('link', exceptions)).toBeNull();
  expect(screen.queryByRole('link', calendars)).toBeNull();
  held.release();
  await screen.findByRole('link', exceptions);
  expect(screen.getByRole('link', calendars)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save working hours' })).toBeNull();
});

it('CA1 announces the same rotation error on each keyboard save and keeps it visible', async () => {
  renderCoreAt(url, [hours('core.calendar:manage')]);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit version' }));
  await user.selectOptions(screen.getByLabelText('Rotation'), 'isoParity');
  const save = screen.getByRole('button', { name: 'Save working hours' });
  const message = 'ISO parity needs exactly two weeks, odd then even.';
  const main = within(screen.getByRole('main'));
  save.focus();
  await user.keyboard('{Enter}');
  expect(main.getByText(message)).toBeTruthy();
  await announced(message);
  await user.keyboard('{Enter}');
  await announced('');
  expect(main.getByText(message)).toBeTruthy();
  await announced(message);
  expect(main.queryByRole('alert')).toBeNull();
  expect(document.activeElement).toBe(save);
});

it('CA1 announces a machine load failure and keeps the recovery instructions visible', async () => {
  renderCoreAt(url, [
    hours('core.equipment:read'),
    { request: { query: CalendarMachines }, error: new Error('offline') },
  ]);
  const message = 'Could not load machine calendars. Reload the page to try again.';
  await announced(message);
  expect(screen.getByText(message, { selector: 'p' }).closest('[role="alert"]')).toBeNull();
});

it('CA1 announces loading and the read-only assignment without offering changes', async () => {
  renderCoreAt(url, [
    hours('core.equipment:read'),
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
  await announced('Loading machines…');
  const select = await screen.findByLabelText('Machine');
  select.focus();
  await user.selectOptions(select, 'mill');
  const message = 'Current calendar: Plant default (Days)';
  await announced(message);
  const group = within(screen.getByRole('group', { name: 'Machine calendar' }));
  expect(group.getByText(message)).toBeTruthy();
  expect(group.queryByRole('status')).toBeNull();
  expect(document.activeElement).toBe(select);
  expect(screen.getByText(/08:00 to 16:00/)).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: /New calendar|New version|Edit version|Save assignment/ }),
  ).toBeNull();
});
