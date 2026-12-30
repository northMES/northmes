// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CorePresentationSettings } from '../../../src/modules/core/screens/presentation/presentation-settings.graphql.ts';
import { CoreSavePresentationSettings } from '../../../src/modules/core/screens/presentation/save-presentation-settings.graphql.ts';
import {
  companiesQuery,
  forbiddenError,
  inCompany,
  settingsViewerQuery,
  viewerQuery,
} from './access-fixtures.ts';
import { plant, renderCoreAt } from './core-app.tsx';

afterEach(cleanup);

const permission = ['core.settings:manage'];
const date = { key: 'dateFormat', source: 'company', value: 'dmyDot', companyValue: 'dmyDot' };
const clock = { key: 'hourCycle', source: 'default', value: 'h23', companyValue: null };
const number = {
  key: 'numberFormat',
  source: 'company',
  value: 'commaPoint',
  companyValue: 'commaPoint',
};
const saved = {
  companyVersion: 7,
  plantVersion: 3,
  rules: [date, clock, { ...number, source: 'plant', value: 'pointComma' }],
};
const read = {
  request: { query: CorePresentationSettings },
  result: { data: { corePresentationSettings: saved } },
};
const reason = 'Match the work instructions';

async function expectFormatMessage(message: string) {
  const visible = await screen.findByText(message, { selector: 'form p' });
  expect(visible.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  expect(await screen.findByText(message, { selector: '#announcer-polite' })).toBeDefined();
}

it('E06-S13 links a reason refused by the command contract to the formats field', async () => {
  renderCoreAt(coreLinks.settings.plantFormats({ plant }).href, [
    viewerQuery(permission),
    companiesQuery(),
    read,
  ]);
  await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Clock' }), 'h12');
  const why = screen.getByRole('textbox', { name: 'Reason' });
  fireEvent.change(why, { target: { value: 'x'.repeat(501) } });
  await userEvent.click(screen.getByRole('button', { name: 'Save formats' }));
  const summary = await screen.findByRole('group', { name: 'Formats not saved' });
  await userEvent.click(within(summary).getByRole('link', { name: /500/ }));
  expect(document.activeElement).toBe(why);
  expect(why.getAttribute('aria-invalid')).toBe('true');
});

it('E06-S13 a forbidden conflict reload closes the editor and offers a way back to Settings', async () => {
  const user = userEvent.setup();
  renderCoreAt(coreLinks.settings.plantFormats({ plant }).href, [
    viewerQuery(permission),
    companiesQuery(),
    read,
    {
      request: {
        query: CoreSavePresentationSettings,
        variables: {
          input: { company: false, version: 3, changes: '{"hourCycle":"h12"}', reason },
        },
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
    { request: read.request, result: { errors: [forbiddenError(['corePresentationSettings'])] } },
  ]);
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Clock' }), 'h12');
  await user.type(screen.getByRole('textbox', { name: 'Reason' }), reason);
  await user.click(screen.getByRole('button', { name: 'Save formats' }));
  await user.click(await screen.findByRole('button', { name: 'Reload format set' }));
  const notice = await screen.findByRole('group', { name: 'Access to formats changed' });
  expect(document.activeElement).toBe(notice);
  expect(within(notice).getByText(/no longer have permission/)).toBeDefined();
  expect(within(notice).getByRole('link', { name: 'Go to Settings' }).getAttribute('href')).toBe(
    '/plant-a/settings',
  );
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: /Reload|Save formats/ })).toBeNull();
  expect(screen.queryByText(/Try again/)).toBeNull();
});

it('E06-S13 links the focused error summary to the required reason and keeps the selected clock', async () => {
  const user = userEvent.setup();
  renderCoreAt(coreLinks.settings.plantFormats({ plant }).href, [
    viewerQuery(permission),
    companiesQuery(),
    read,
  ]);
  const hours = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Clock' });
  await user.selectOptions(hours, '12-hour, 2:05 pm');
  await user.click(screen.getByRole('button', { name: 'Save formats' }));
  const summary = await screen.findByRole('group', { name: 'Formats not saved' });
  expect(document.activeElement).toBe(summary);
  await user.click(within(summary).getByRole('link', { name: /Enter a reason/ }));
  expect(document.activeElement).toBe(
    screen.getByRole('textbox', { name: 'Reason', description: /Enter a reason/ }),
  );
  expect(hours.value).toBe('h12');
});

it('E06-S13 keeps a stale company edit through a failed reload and uses the refreshed company version on retry', async () => {
  const user = userEvent.setup();
  const request = { query: CorePresentationSettings, variables: inCompany };
  const company = { companyVersion: 7, plantVersion: 0, rules: [date, clock, number] };
  const latest = {
    ...company,
    companyVersion: 8,
    rules: [date, { ...clock, source: 'company', value: 'h12', companyValue: 'h12' }, number],
  };
  const clear = (version: number) => ({
    query: CoreSavePresentationSettings,
    variables: {
      input: { ...inCompany, company: true, version, changes: '{"dateFormat":null}', reason },
    },
  });
  renderCoreAt(coreLinks.settings.companyFormats({ plant }).href, [
    settingsViewerQuery(permission),
    companiesQuery(),
    { request, result: { data: { corePresentationSettings: company } } },
    {
      request: clear(7),
      result: {
        errors: [
          {
            message: 'Conflict',
            extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
          },
        ],
      },
    },
    { request, error: new Error('Network failed') },
    { request, result: { data: { corePresentationSettings: latest } } },
    {
      request: clear(8),
      result: {
        data: {
          coreSavePresentationSettings: {
            ...latest,
            companyVersion: 9,
            rules: [
              { ...date, source: 'default', value: 'iso', companyValue: null },
              latest.rules[1],
              number,
            ],
          },
        },
      },
    },
  ]);
  const dates = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Date format' });
  const why = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Reason' });
  const save = () => user.click(screen.getByRole('button', { name: 'Save formats' }));
  await user.selectOptions(dates, 'Use default: 2026-10-25, year first (ISO)');
  await user.type(why, reason);
  await save();
  const reload = await screen.findByRole('button', { name: 'Reload format set' });
  expect(document.activeElement).toBe(
    screen.getByRole('group', { name: /changed while you edited/ }),
  );
  await user.click(reload);
  await expectFormatMessage('Could not reload formats. Your entries are kept. Try again.');
  expect(why.value).toBe(reason);
  expect(dates.value).toBe('');
  await user.click(reload);
  await expectFormatMessage('Formats reloaded.');
  expect(document.activeElement).toBe(dates);
  expect(why.value).toBe('');
  expect(dates.value).toBe('dmyDot');
  await user.selectOptions(dates, 'Use default: 2026-10-25, year first (ISO)');
  await user.type(why, reason);
  await save();
  await expectFormatMessage('Formats saved.');
  expect(
    screen.getByRole('combobox', { name: 'Date format', description: /Source: default/ }),
  ).toBeDefined();
});

it('E06-S13 shows sources and examples and saves only the cleared and changed plant overrides', async () => {
  const user = userEvent.setup();
  renderCoreAt(coreLinks.settings.plantFormats({ plant }).href, [
    viewerQuery(permission),
    companiesQuery(),
    read,
    {
      request: {
        query: CoreSavePresentationSettings,
        variables: {
          input: {
            company: false,
            version: 3,
            reason,
            changes: '{"hourCycle":"h12","numberFormat":null}',
          },
        },
      },
      result: {
        data: {
          coreSavePresentationSettings: {
            ...saved,
            plantVersion: 4,
            rules: [date, { ...clock, source: 'plant', value: 'h12' }, number],
          },
        },
      },
    },
  ]);
  const dates = await screen.findByRole('combobox', {
    name: 'Date format',
    description: /Source: company/,
  });
  expect(screen.getByText(/Preview the formats in each field/)).toBeDefined();
  expect(screen.queryByText(/Reload the page to see saved formats/)).toBeNull();
  expect(
    within(dates)
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual([
    'Use company value: 25.10.2026, day first with dots',
    '2026-10-25, year first (ISO)',
    '25.10.2026, day first with dots',
    '25/10/2026, day first with slashes',
    '10/25/2026, month first with slashes',
  ]);
  const hours = screen.getByRole('combobox', { name: 'Clock', description: /Source: default/ });
  const numbers = screen.getByRole('combobox', {
    name: 'Number format',
    description: /Source: plant/,
  });
  expect(
    within(hours)
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual(['Use default: 24-hour, 14:05', '24-hour, 14:05', '12-hour, 2:05 pm']);
  expect(
    within(numbers)
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual([
    'Use company value: 1,234.5, comma and point',
    '1\u00a0234,5, space and comma',
    '1,234.5, comma and point',
    '1.234,5, point and comma',
  ]);
  await user.selectOptions(hours, '12-hour, 2:05 pm');
  await user.selectOptions(numbers, 'Use company value: 1,234.5, comma and point');
  await user.type(screen.getByRole('textbox', { name: /Reason/ }), reason);
  await user.click(screen.getByRole('button', { name: 'Save formats' }));
  await expectFormatMessage('Formats saved.');
  expect(
    screen.getByRole('combobox', { name: 'Number format', description: /Source: company/ }),
  ).toBeDefined();
});

for (const company of [true, false]) {
  const title = company ? 'Company formats' : 'Plant formats';
  it(`E06-S13 ${title} refuses a viewer without settings permission at that scope`, async () => {
    const link = company ? coreLinks.settings.companyFormats : coreLinks.settings.plantFormats;
    renderCoreAt(link({ plant }).href, [
      company ? settingsViewerQuery([]) : viewerQuery([]),
      companiesQuery(),
    ]);
    expect(await screen.findByRole('heading', { name: `No access to ${title}` })).toBeDefined();
    expect(
      await screen.findByText(
        company ? /core.settings:manage.*Acme AB/ : /core.settings:manage.*Plant A/,
      ),
    ).toBeDefined();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
}
