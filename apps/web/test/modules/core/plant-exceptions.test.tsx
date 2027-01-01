// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CoreCalendarDeviations } from '../../../src/modules/core/screens/calendars/calendar-deviations.graphql.ts';
import { CoreCreateCalendarDeviation } from '../../../src/modules/core/screens/calendars/create-calendar-deviation.graphql.ts';
import { CoreDeleteCalendarDeviation } from '../../../src/modules/core/screens/calendars/delete-calendar-deviation.graphql.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
import { plant, renderCoreAt } from './core-app.tsx';
import { cnc1, cnc2, forbidden, mach, machine, machinesQuery } from './equipment-fixtures.ts';

afterEach(cleanup);

const href = coreLinks.settings.calendars({ plant }, { source: 'plant' }).href;

async function announced(text: string) {
  await waitFor(() => expect(document.getElementById(politeRegionId)?.textContent).toContain(text));
}

function exceptions(equipmentIds?: string[], id: string = crypto.randomUUID()) {
  return {
    request: { query: CoreCalendarDeviations },
    result: {
      data: {
        coreViewer: { plantPermissions: ['core.calendar:manage'] },
        coreCalendars: [{ isDefault: true, timeZone: 'Europe/Stockholm' }],
        coreCalendarDeviations: equipmentIds
          ? [
              {
                id,
                kind: 'overtime',
                startsLocal: '2030-01-07T06:00',
                endsLocal: '2030-01-07T08:00',
                reason: 'Extra shift',
                equipmentIds,
              },
            ]
          : [],
      },
    },
  };
}

it('#72 CA2 keeps the exceptions editor behind an explicit link for a preview URL', async () => {
  renderCoreAt(`${href}&preview=empty`, [exceptions([]), machinesQuery([cnc1])], {
    examples: false,
  });
  const open = await screen.findByRole('link', { name: 'Open live data' });
  expect(open.getAttribute('href')).toBe(href);
  expect(screen.queryByRole('button', { name: 'Add exception' })).toBeNull();
  await userEvent.click(open);
  await screen.findByRole('button', { name: 'Add exception' });
});

it('#72 retries only the list after saving a copy until the returned id appears', async () => {
  const saved = exceptions([]);
  const created = crypto.randomUUID();
  const fresh = exceptions([], created);
  fresh.result.data.coreCalendarDeviations.push(...saved.result.data.coreCalendarDeviations);
  renderCoreAt(href, [
    machinesQuery([cnc1]),
    saved,
    {
      request: {
        query: CoreCreateCalendarDeviation,
        variables: {
          input: {
            kind: 'overtime',
            startsLocal: '2030-01-07T06:00',
            endsLocal: '2030-01-07T08:00',
            reason: 'Extra shift',
            equipmentIds: [],
          },
        },
      },
      result: { data: { coreCreateCalendarDeviation: { id: created } } },
    },
    { request: saved.request, error: new Error('Offline') },
    saved,
    saved,
    fresh,
  ]);
  const user = userEvent.setup();
  await screen.findByRole('option', { name: 'CNC1, CNC 1' });
  await user.click(await screen.findByRole('button', { name: /Copy/ }));
  expect(screen.getByLabelText<HTMLTextAreaElement>('Reason').value).toBe('Extra shift');
  await user.click(screen.getByRole('button', { name: 'Add exception' }));
  const retry = async (missing = false) => {
    const main = within(screen.getByRole('main'));
    const button = await main.findByRole('button', { name: 'Retry list refresh' });
    const message = main.getByText(/^Added exception/);
    expect(message.textContent).toContain(`Added exception ${created}`);
    if (missing) expect(message.textContent).toMatch(/removed.*Reload the page/);
    else await announced('Could not refresh the list');
    expect(main.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add exception' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    await user.click(button);
  };
  await retry();
  await retry(true);
  await retry(true);
  const original = saved.result.data.coreCalendarDeviations[0]?.id;
  expect((await screen.findByText('Original')).closest('tr')?.textContent).toContain(original);
  expect(screen.getByText('Added').closest('tr')?.textContent).toContain(created);
  await user.click(
    screen.getByRole('button', { name: `Remove Original Overtime: Extra shift, ${original}` }),
  );
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toContain('Original Overtime');
  expect(dialog.textContent).toContain(original);
});

it('#72 distinguishes identical rows and blocks a second removal while the deleted id is still listed', async () => {
  const id = crypto.randomUUID();
  const other = crypto.randomUUID();
  const saved = exceptions([], id);
  const fresh = exceptions([], other);
  saved.result.data.coreCalendarDeviations.push(...fresh.result.data.coreCalendarDeviations);
  renderCoreAt(href, [
    machinesQuery([]),
    saved,
    {
      request: { query: CoreDeleteCalendarDeviation, variables: { input: { id } } },
      result: { data: { coreDeleteCalendarDeviation: { id } } },
    },
    saved,
    fresh,
  ]);
  const user = userEvent.setup();
  const label = (value: string) => `Remove Overtime: Extra shift, ${value}`;
  await user.click(await screen.findByRole('button', { name: label(id) }));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toContain(id);
  await user.click(within(dialog).getByRole('button', { name: 'Remove exception' }));
  const main = within(screen.getByRole('main'));
  await announced('Refreshing the list');
  await announced('The list is out of date');
  expect(main.getByText(/^Removed exception/).textContent).toContain(`Removed exception ${id}`);
  expect(main.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Retry list refresh' }));
  await screen.findByRole('button', { name: label(other) });
  await announced('Calendar exceptions refreshed.');
  expect(screen.queryByRole('button', { name: label(id) })).toBeNull();
});

it('#72 disables removal for an invalid saved exception id', async () => {
  renderCoreAt(href, [machinesQuery([]), exceptions([], 'invalid')]);
  const remove = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Remove Overtime: Extra shift, invalid',
  });
  expect(remove.disabled).toBe(true);
});

it('#72 keeps the whole plant and duplicate machines out of a machine list and retains the remaining selection', async () => {
  const user = userEvent.setup();
  renderCoreAt(href, [machinesQuery([cnc1, cnc2]), exceptions()]);
  await screen.findByRole('option', { name: 'CNC1, CNC 1' });
  const first = screen.getByLabelText('Machine');
  await user.selectOptions(first, cnc1.id);
  await user.click(screen.getByRole('button', { name: 'Add machine' }));
  const second = screen.getByLabelText('Machine 2');
  expect(within(second).queryByText('CNC1, CNC 1')).toBeNull();
  for (const select of [first, second])
    expect(within(select).queryByText('Whole plant')).toBeNull();
  await user.selectOptions(second, cnc2.id);
  expect(within(first).queryByText('CNC2, CNC 2')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Remove CNC1, CNC 1' }));
  expect(screen.getByLabelText<HTMLSelectElement>('Machine').value).toBe(cnc2.id);
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
});

it('#72 keeps the original protected while correcting a copy and stops at 100 machines', async () => {
  const machines = Array.from({ length: 101 }, (_, i) => machine(`M${i}`, 'Mill', mach));
  const ids = machines.slice(0, 100).map(({ id }) => id);
  renderCoreAt(href, [machinesQuery(machines), exceptions(ids)]);
  await screen.findByRole('option', { name: 'M100, Mill' });
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /Copy/ }));
  expect(screen.getByLabelText<HTMLSelectElement>('Machine 100').value).toBe(ids[99]);
  expect(screen.queryByRole('button', { name: 'Add machine' })).toBeNull();
  expect(screen.getByLabelText<HTMLSelectElement>('Kind').value).toBe('overtime');
  expect(screen.getByLabelText<HTMLTextAreaElement>('Reason').value).toBe('Extra shift');
  const remove = screen.getByRole<HTMLButtonElement>('button', {
    name: /^Remove Overtime: Extra shift,/,
  });
  expect(remove.disabled).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Cancel copy' }));
  expect(remove.disabled).toBe(false);
  expect(screen.getByLabelText<HTMLSelectElement>('Machine').value).toBe('');
});

it.each([machinesQuery([cnc1]), forbidden(machinesQuery().request)])(
  '#72 refuses to copy an incomplete machine list and leaves plant scope unselected (%#)',
  async (read) => {
    renderCoreAt(href, [read, exceptions([cnc1.id, cnc2.id])]);
    await screen.findByText(/Cannot copy/);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /Copy/ }).disabled).toBe(true);
    expect(screen.getByLabelText<HTMLSelectElement>('Machine').value).toBe('');
  },
);
