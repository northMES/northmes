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
  forbidden,
  Refusal,
  renderShellAt,
  viewer,
} from './settings-fixtures.tsx';

afterEach(cleanup);

const permission = 'core.settings:manage';
const path = '/plant-a/settings/general';

async function expectConfirmation(message: string) {
  const visible = await screen.findByText(message, { selector: 'form p' });
  expect(await screen.findByText(message, { selector: '#announcer-polite' })).toBeDefined();
  expect(visible.closest('[role="status"], [aria-live]')).toBeNull();
}

describe('#89 General company settings', () => {
  it('guards navigation and locks editing during a save, keeping the draft if access was revoked', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const api = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer([], [permission]),
      CoreDataLanguageSettings: () => ({
        coreDataLanguageSettings: { dataLanguage: 'sv', version: 1 },
      }),
      CoreSaveDataLanguage: forbidden,
    });
    const fetch: typeof globalThis.fetch = async (url, init) => {
      if (init?.body && JSON.parse(String(init.body)).operationName === 'CoreSaveDataLanguage') {
        started.resolve();
        await pending.promise;
      }
      return api.fetch(url, init);
    };
    const router = renderShellAt(path, shellModules, { fetch });
    const language = await screen.findByRole('combobox', { name: 'Data language' });
    await user.selectOptions(language, 'other');
    const tag = screen.getByLabelText('Language tag');
    const reason = screen.getByLabelText('Reason');
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    await user.type(tag, 'fr-CA');
    await user.type(reason, 'Printed labels');
    await user.click(screen.getByRole('button', { name: 'Save company' }));
    await started.promise;
    await user.type(reason, ' late');
    await user.type(tag, '-x-late');
    await user.selectOptions(language, 'de');
    await user.click(cancel);
    router.history.push('/plant-a/all-pages');
    await user.click(await screen.findByRole('button', { name: 'Stay on page' }));
    expect(router.state.location.pathname).toBe(path);
    expect(screen.getByDisplayValue('fr-CA')).toBe(tag);
    expect(screen.getByDisplayValue('Printed labels')).toBe(reason);
    pending.resolve();
    expect(
      await screen.findByText('You need permission to manage settings at the company.'),
    ).toBeDefined();
    expect(screen.getByDisplayValue('fr-CA')).toBe(tag);
    expect(screen.getByDisplayValue('Printed labels')).toBe(reason);
    await user.click(cancel);
    expect(screen.getByDisplayValue('Swedish')).toBe(language);
    expect(screen.queryByLabelText('Language tag')).toBeNull();
  });

  it('links a server dataLanguage refusal to the custom tag and keeps the entered value', async () => {
    const user = userEvent.setup();
    const message = 'Choose a different language tag.';
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer([], [permission]),
      CoreDataLanguageSettings: () => ({
        coreDataLanguageSettings: { dataLanguage: 'sv', version: 1 },
      }),
      CoreSaveDataLanguage: () =>
        new Refusal({
          message: 'Invalid input',
          extensions: {
            code: 'BAD_USER_INPUT',
            fieldErrors: [{ path: ['dataLanguage'], message }],
          },
        }),
    });
    renderShellAt(path, shellModules, { fetch });
    const language = await screen.findByRole('combobox', { name: 'Data language' });
    await user.selectOptions(language, 'other');
    const tag = screen.getByLabelText('Language tag');
    await user.type(screen.getByLabelText('Reason'), 'Match labels');
    await user.click(screen.getByRole('button', { name: 'Save company' }));
    expect(await screen.findByRole('link', { name: 'Choose a language.' })).toBeDefined();
    expect(seen.some((r) => r.operationName === 'CoreSaveDataLanguage')).toBe(false);
    expect((tag as HTMLInputElement).value).toBe('');
    await user.type(tag, 'fr-CA');
    expect((tag as HTMLInputElement).value).toBe('fr-CA');
    await user.click(screen.getByRole('button', { name: 'Save company' }));
    await user.click(await screen.findByRole('link', { name: message }));
    expect(document.activeElement).toBe(tag);
    expect(tag.getAttribute('aria-invalid')).toBe('true');
    expect(language.getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByDisplayValue('fr-CA')).toBe(tag);
  });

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
      await screen.findByText('Choose a language.', {
        selector: '[id$="-error"]',
      }),
    ).toBeDefined();
    await user.clear(screen.getByLabelText('Language tag'));
    await user.type(screen.getByLabelText('Language tag'), 'FR-ca');
    await user.type(screen.getByLabelText('Reason'), 'New labels');
    await user.click(save);
    expect(await screen.findByText('Data language saved.', { selector: 'form p' })).toBeDefined();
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
    const router = renderShellAt('/plant-a/settings', shellModules, { fetch });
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
    await expectConfirmation('Data language saved.');
    await user.selectOptions(language, '');
    expect(screen.getByDisplayValue('Not set')).toBe(language);
    await user.type(reason, 'Mixed');
    await user.click(save);
    await expectConfirmation('Data language cleared.');
    expect((language as HTMLSelectElement).value).toBe('');
    expect(screen.queryByText('Changes not saved')).toBeNull();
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
    router.history.push('/plant-a/all-pages');
    expect(await screen.findByRole('heading', { name: 'All pages', level: 1 })).toBeDefined();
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
