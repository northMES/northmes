// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../src/modules.ts';
import {
  companies,
  companyId,
  fakeApi,
  Refusal,
  renderShellAt,
  viewer,
} from './settings-fixtures.tsx';

afterEach(cleanup);

const permission = 'core.settings:manage';
const path = '/plant-a/settings/general';

describe('#89 General company settings', () => {
  it('keeps the draft on conflict and uses the reloaded version for a new custom tag', async () => {
    let version = 0;
    const user = userEvent.setup();
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer([], [permission]),
      CoreDataLanguageSettings: () => ({
        coreDataLanguageSettings: { dataLanguage: version ? 'de' : null, version },
      }),
      CoreSaveDataLanguage: () => {
        if (version === 0) {
          version = 1;
          return new Refusal({
            message: 'Conflict',
            extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
          });
        }
        return { coreSaveDataLanguage: { dataLanguage: 'fr-CA', version: 2 } };
      },
    });
    renderShellAt(path, shellModules, { fetch });
    const language = await screen.findByRole('combobox', { name: 'Data language' });
    const save = screen.getByRole('button', { name: 'Save company' });
    await user.selectOptions(language, 'sv');
    await user.type(screen.getByLabelText('Reason'), 'Labels');
    await user.click(save);
    const reload = await screen.findByRole('button', { name: 'Reload data language' });
    expect(screen.getByDisplayValue('Labels')).toBeDefined();
    await user.click(reload);
    expect(await screen.findByDisplayValue('German')).toBeDefined();
    await user.selectOptions(language, 'other');
    await user.type(screen.getByLabelText('Language tag'), 'en_US');
    await user.click(save);
    expect(
      await screen.findByText('Enter a language tag such as en-GB.', {
        selector: '[id$="-error"]',
      }),
    ).toBeDefined();
    await user.clear(screen.getByLabelText('Language tag'));
    await user.type(screen.getByLabelText('Language tag'), 'FR-ca');
    await user.type(screen.getByLabelText('Reason'), 'New labels');
    await user.click(save);
    expect(await screen.findByText('Data language saved.')).toBeDefined();
    expect(
      seen.filter((r) => r.operationName === 'CoreSaveDataLanguage').at(-1)?.variables,
    ).toEqual({ input: { companyId, dataLanguage: 'fr-CA', version: 1, reason: 'New labels' } });
  });
  it('keeps an unlisted tag, saves the selection without a plant and clears at the next version', async () => {
    const user = userEvent.setup();
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer([], [permission]),
      CoreDataLanguageSettings: () => ({
        coreDataLanguageSettings: { dataLanguage: 'zh-Hant-TW', version: 3 },
      }),
      CoreSaveDataLanguage: ({ input }) => {
        const { dataLanguage, version } = input as { dataLanguage: string | null; version: number };
        return { coreSaveDataLanguage: { dataLanguage, version: version + 1 } };
      },
    });
    renderShellAt('/plant-a/settings', shellModules, { fetch });
    expect(await screen.findByDisplayValue('zh-Hant-TW')).toBeDefined();
    expect(screen.getByRole('link', { name: 'General' }).getAttribute('href')).toBe(path);
    expect(seen.find((r) => r.operationName === 'CoreDataLanguageSettings')).toMatchObject({
      plant: null,
      variables: { companyId },
    });
    const language = screen.getByRole('combobox', { name: 'Data language' });
    const reason = screen.getByLabelText('Reason');
    const save = screen.getByRole('button', { name: 'Save company' });
    await user.selectOptions(language, 'sv');
    await user.click(save);
    expect(
      await screen.findByText('Enter a reason.', { selector: '[id$="-error"]' }),
    ).toBeDefined();
    await user.type(reason, 'Labels');
    await user.click(save);
    expect(await screen.findByText('Data language saved.')).toBeDefined();
    await user.selectOptions(language, '');
    await user.type(reason, 'Mixed');
    await user.click(save);
    expect(await screen.findByText('Data language cleared.')).toBeDefined();
    expect(seen.filter((r) => r.operationName === 'CoreSaveDataLanguage')).toMatchObject([
      {
        plant: null,
        variables: { input: { companyId, dataLanguage: 'sv', reason: 'Labels', version: 3 } },
      },
      {
        plant: null,
        variables: { input: { companyId, dataLanguage: null, reason: 'Mixed', version: 4 } },
      },
    ]);
  });
  it('hides General and refuses a direct visit for a plant manager', async () => {
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer([permission], []),
    });
    renderShellAt(path, shellModules, { fetch });
    expect(await screen.findByRole('heading', { name: 'No access to General' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'General' })).toBeNull();
    expect(seen.some((request) => request.operationName === 'CoreDataLanguageSettings')).toBe(
      false,
    );
  });
});
