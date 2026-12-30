// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { CorePresentationSettings } from '../../../src/modules/core/screens/presentation/presentation-settings.graphql.ts';
import { CoreSavePresentationSettings } from '../../../src/modules/core/screens/presentation/save-presentation-settings.graphql.ts';
import { companiesQuery, settingsViewerQuery, viewerQuery } from './access-fixtures.ts';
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
  expect(
    within(dates)
      .getAllByRole('option')
      .map((o) => o.textContent),
  ).toEqual([
    'Use company value: 25.10.2026',
    '2026-10-25',
    '25.10.2026',
    '25/10/2026',
    '10/25/2026',
  ]);
  const hours = screen.getByRole('combobox', { name: 'Clock', description: /Source: default/ });
  const numbers = screen.getByRole('combobox', {
    name: 'Number format',
    description: /Source: plant/,
  });
  await user.selectOptions(hours, '2:05 pm');
  await user.selectOptions(numbers, 'Use company value: 1,234.5');
  await user.type(screen.getByRole('textbox', { name: /Reason/ }), reason);
  await user.click(screen.getByRole('button', { name: 'Save formats' }));
  expect(await screen.findByText('Formats saved.')).toBeDefined();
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
