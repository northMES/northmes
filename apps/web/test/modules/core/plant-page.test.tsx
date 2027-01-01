// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { ApolloLink } from '@apollo/client/link';
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { print } from 'graphql';
import { afterEach, describe, expect, it } from 'vitest';
import { CorePlantClock } from '../../../src/modules/core/screens/plant/plant-clock.graphql.ts';
import { PlantOverview } from '../../../src/modules/core/screens/plant/plant-overview.graphql.ts';
import { CoreRenamePlant } from '../../../src/modules/core/screens/plant/rename-plant.graphql.ts';
import { holdRequests, plant, renderCoreAt } from './core-app.tsx';

afterEach(cleanup);

/** A field by its label, with its value, whether it is read-only and its description. */
function field(name: string, role: 'textbox' | 'combobox' = 'textbox') {
  const element = screen.getByRole(role, { name }) as HTMLInputElement | HTMLSelectElement;
  const described = (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
  return {
    element,
    value: element.value,
    readOnly: element.hasAttribute('readonly'),
    invalid: element.getAttribute('aria-invalid') === 'true',
    described,
  };
}

describe("the plant's own page in plant settings (design #767, PP1 to PP7)", () => {
  it('PP1 a rename-only user can edit without calendar access and keeps the draft on conflict', async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    const rename = holdRequests((operation) => operation.operationName === 'CoreRenamePlant');
    const capture = new ApolloLink((operation, forward) => {
      requests.push(print(operation.query));
      return forward(operation);
    });
    renderCoreAt(
      coreLinks.settings.plant({ plant: 'blank-works/west' }).href,
      [
        {
          request: { query: PlantOverview },
          result: {
            data: {
              coreViewer: { plantPermissions: ['core.plant:update'] },
              coreCompanies: [
                {
                  id: '2',
                  name: 'Blank Works',
                  slug: 'blank-works',
                  plants: [{ id: 'p2', slug: 'west', name: 'West', version: 3 }],
                },
              ],
            },
          },
        },
        {
          request: {
            query: CoreRenamePlant,
            variables: { input: { id: 'p2', expectedVersion: 3, name: 'West Mill' } },
          },
          result: {
            errors: [
              {
                message: 'Conflict',
                extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
              },
            ],
          },
        },
      ],
      { companyScoped: true, examples: false, hold: ApolloLink.from([capture, rename.link]) },
    );
    await user.type(await screen.findByRole('textbox', { name: 'Plant name' }), ' Mill');
    expect(screen.queryByText('Time zone')).toBeNull();
    expect(screen.queryByText(/^No plant clock yet/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Plant working hours' })).toBeNull();
    const save = screen.getByRole('button', { name: 'Save plant name' });
    await user.click(save);
    expect(save.getAttribute('aria-busy')).toBe('true');
    rename.release();
    expect(await screen.findByRole('button', { name: 'Reload plant' })).toBeTruthy();
    expect(save.hasAttribute('aria-busy')).toBe(false);
    expect(field('Plant name').value).toBe('West Mill');
    expect(requests.join('\n')).not.toContain('corePlantClock');
  });
  it('PP1 hides the clock and working hours link when the plant is missing', async () => {
    renderCoreAt(
      coreLinks.settings.plant({ plant: 'blank-works/west' }).href,
      [
        {
          request: { query: PlantOverview },
          result: {
            data: {
              coreCompanies: [],
              coreViewer: { plantPermissions: ['core.calendar:read'] },
            },
          },
        },
      ],
      { companyScoped: true, examples: false },
    );
    expect(await screen.findByText('Plant unavailable')).toBeTruthy();
    expect(screen.queryByText('America/New_York')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Plant working hours' })).toBeNull();
  });
  it('PP1 explains a refused clock read without offering calendar setup', async () => {
    renderCoreAt(
      coreLinks.settings.plant({ plant: 'blank-works/west' }).href,
      [
        {
          request: { query: PlantOverview },
          result: {
            data: {
              coreViewer: { plantPermissions: ['core.calendar:read'] },
              coreCompanies: [
                {
                  id: '2',
                  name: 'Blank Works',
                  slug: 'blank-works',
                  plants: [{ id: 'p2', slug: 'west', name: 'West', version: 3 }],
                },
              ],
            },
          },
        },
        {
          request: { query: CorePlantClock },
          result: {
            errors: [
              {
                message: 'Forbidden',
                path: ['corePlantClock'],
                extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' },
              },
            ],
          },
        },
      ],
      { companyScoped: true, examples: false },
    );
    expect(
      await screen.findByText('You need the permission to read calendars at this plant'),
    ).toBeTruthy();
    expect(screen.queryByText(/^No plant clock yet/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Plant working hours' })).toBeNull();
  });
  it('PP1 uses the saved clock and the plant hour cycle before shifts exist', async () => {
    renderCoreAt(
      coreLinks.settings.plant({ plant: 'blank-works/west' }, { preview: 'example' }).href,
      [
        {
          request: { query: PlantOverview },
          result: {
            data: {
              coreCompanies: [
                {
                  id: '2',
                  name: 'Blank Works',
                  slug: 'blank-works',
                  plants: [{ id: 'p2', slug: 'west', name: 'West Works', version: 1 }],
                },
              ],
              coreViewer: { plantPermissions: ['core.settings:manage', 'core.calendar:read'] },
            },
          },
        },
        {
          request: { query: CorePlantClock },
          result: {
            data: {
              corePlantClock: { timeZone: 'America/New_York', productionDayStart: '14:05' },
            },
          },
        },
      ],
      {
        companyScoped: true,
        examples: false,
        presentation: { dateFormat: 'iso', hourCycle: 'h12', numberFormat: 'spaceComma' },
      },
    );
    expect(await screen.findByText('America/New_York')).toBeTruthy();
    expect(screen.getByText('2:05 pm')).toBeTruthy();
    expect(screen.getByText(/fixed because schedules and deadlines/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Plant name' })).toBeNull();
  });
  it('PP1 uses the full company and plant address even when a new plant shares the example slug', async () => {
    renderCoreAt(
      coreLinks.settings.plant({ plant: 'blank-works/plant-a' }).href,
      [
        {
          request: { query: PlantOverview },
          result: {
            data: {
              coreViewer: { plantPermissions: ['core.plant:update', 'core.calendar:read'] },
              coreCompanies: [
                {
                  id: '1',
                  name: 'Demo Works',
                  slug: 'demo-works',
                  plants: [{ id: 'p1', slug: 'plant-a', name: 'Plant A', version: 1 }],
                },
                {
                  id: '2',
                  name: 'Blank Works',
                  slug: 'blank-works',
                  plants: [{ id: 'p2', slug: 'plant-a', name: 'West Works', version: 1 }],
                },
              ],
            },
          },
        },
        { request: { query: CorePlantClock }, result: { data: { corePlantClock: null } } },
      ],
      { companyScoped: true },
    );
    expect(await screen.findByText('West Works')).toBeTruthy();
    expect(field('Plant name').value).toBe('West Works');
    expect(screen.getByText(/^No plant clock yet/)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Plant working hours' }).getAttribute('href'),
    ).toContain('/blank-works/plant-a/settings/calendars?source=plant');
    expect(screen.queryByText(/fixture G1/)).toBeNull();
    expect(screen.queryByText(/Calendar A1/)).toBeNull();
  });
  it("PP1 shows the name editable, the slug read-only, and the zone and the day start fixed since the plant's first calendar version", async () => {
    renderCoreAt(coreLinks.settings.plant({ plant }, { preview: 'example' }).href, []);
    await screen.findByRole('heading', { level: 1, name: 'Plant' });

    expect(screen.getByText('Plant A, plant-a')).toBeTruthy();
    expect(field('Name')).toMatchObject({ value: 'Plant A', readOnly: false });
    expect(field('Slug')).toMatchObject({ value: 'plant-a', readOnly: true });
    expect(field('Time zone')).toMatchObject({ value: 'Europe/Stockholm', readOnly: true });
    expect(field('Production day start')).toMatchObject({ value: '06:00', readOnly: true });
    expect(screen.getByText("Fixed since the plant's first calendar version")).toBeTruthy();
    expect(screen.getByText(/Calendar A1 is in effect from Mon 5 Jan 2026\./)).toBeTruthy();
    expect(
      screen.getByText(
        'The production day of Mon 2 Nov runs from Mon 2 Nov 06:00 to Tue 3 Nov 06:00.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'The production day of Sat 27 Mar 2027 lasts 23 h, because the clocks go forward that night.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save plant' }).hasAttribute('disabled')).toBe(true);
  });

  it('PP4 a plant without a calendar version takes a zone and a day start, and refuses 02:30 in Europe/Stockholm (ADR 0025, CAL8)', async () => {
    renderCoreAt(coreLinks.settings.plant({ plant }, { preview: 'noCalendar' }).href, []);
    await screen.findByRole('heading', { level: 1, name: 'Plant' });

    expect(field('Time zone', 'combobox').value).toBe('Europe/Stockholm');
    const dayStart = field('Production day start');
    expect(dayStart.readOnly).toBe(false);

    await userEvent.clear(dayStart.element);
    await userEvent.type(dayStart.element, '02:30');
    await userEvent.tab();
    expect(field('Production day start')).toMatchObject({ invalid: true });
    expect(field('Production day start').described).toContain(
      '02:30 is skipped on Sun 28 Mar 2027 and occurs twice on Sun 31 Oct 2027 in Europe/Stockholm. Choose a time outside the hour the clocks change.',
    );

    // A change clears the error at once; the next check runs when the field is left.
    await userEvent.clear(dayStart.element);
    await userEvent.type(dayStart.element, '06:00');
    expect(field('Production day start').invalid).toBe(false);

    await userEvent.clear(dayStart.element);
    await userEvent.type(dayStart.element, '6');
    await userEvent.tab();
    expect(field('Production day start').described).toContain(
      'Enter the production day start as HH:MM, such as 06:00.',
    );

    await userEvent.clear(dayStart.element);
    await userEvent.type(dayStart.element, '06:00');
    await userEvent.tab();
    expect(field('Production day start').invalid).toBe(false);
  });

  it('PP1 at another plant than the fixture names the fixture instead of showing Plant A as this plant', async () => {
    renderCoreAt(coreLinks.settings.plant({ plant: 'plant-b' }, { preview: 'example' }).href, []);
    await screen.findByRole('heading', { level: 1, name: 'Plant' });

    expect(await screen.findByText(/^The mock data holds Plant A only, at plant-a\./)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Slug' })).toBeNull();
  });

  it('PP4 the other plant settings pages ignore the noCalendar preview', async () => {
    renderCoreAt(
      coreLinks.settings.calendars.calendar({ plant, calendarId: 'A1' }, { preview: 'noCalendar' })
        .href,
      [],
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Calendar A1' })).toBeTruthy();
  });

  it('PP5 to PP7 the preview key opens the loading, failed and no-access states on mock data', async () => {
    renderCoreAt(coreLinks.settings.plant({ plant }, { preview: 'loading' }).href, []);
    expect(await screen.findByText('Loading the plant.')).toBeTruthy();
    cleanup();

    renderCoreAt(coreLinks.settings.plant({ plant }, { preview: 'error' }).href, []);
    expect(await screen.findByText('Could not load the plant')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    cleanup();

    renderCoreAt(coreLinks.settings.plant({ plant }, { preview: 'forbidden' }).href, []);
    expect(await screen.findByText('You need the permission to change this plant')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });
});
