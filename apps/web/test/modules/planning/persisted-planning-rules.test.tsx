// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import {
  type Answers,
  companies,
  fakeApi,
  forbidden,
  Refusal,
  renderShellAt,
  unreachable,
  viewer,
} from '../../settings-fixtures.tsx';

afterEach(cleanup);
const plant = 'acme/plant-a';
function open(answers: Answers, preview = '', modules?: () => Response) {
  const { fetch, seen } = fakeApi({
    CoreCompanies: () => ({
      coreCompanies: companies().coreCompanies.map((company) => ({ ...company, slug: 'acme' })),
    }),
    CoreViewer: () => viewer(['planning.settings:manage'], []),
    ...answers,
  });
  renderShellAt(planningLinks.settings.rules({ plant }).href + preview, shellModules, {
    companyScoped: true,
    fetch: async (url, init) =>
      modules && String(url).includes('/web/modules?') ? modules() : fetch(url, init),
  });
  return seen;
}

function openWithRefresh(initialHours = '8.5', initialFormat = 'spaceComma', savedHours = '8.55') {
  const original = companies().coreCompanies[0].plants[0];
  let id = original.id;
  let numberFormat = initialFormat;
  const seen = open(
    {
      PlanningSettings: () => ({ planningSettings: settings(3, initialHours) }),
      PlanningSaveSettings: () => ({ planningSaveSettings: settings(4, savedHours) }),
    },
    '',
    () =>
      Response.json({
        plant: {
          ...original,
          id,
          timeZone: 'UTC',
          presentation: { dateFormat: 'iso', hourCycle: 'h23', numberFormat },
        },
      }),
  );
  return {
    seen,
    refresh(format: string, mismatch = false) {
      id = mismatch ? companies().coreCompanies[0].plants[1].id : original.id;
      numberFormat = format;
      window.dispatchEvent(new Event('online'));
    },
  };
}

function settings(plantVersion: number, hours: string | null) {
  return {
    __typename: 'PlanningSettings',
    plantVersion,
    companyVersion: 1,
    rules: [
      {
        __typename: 'PlanningRule',
        key: 'frozenHours',
        value: hours ?? '8',
        source: hours === null ? 'company' : 'plant',
        companyValue: '8',
      },
      {
        __typename: 'PlanningRule',
        key: 'toolOverridesCycleTime',
        value: 'false',
        source: 'default',
        companyValue: null,
      },
    ],
  };
}
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save planning rules' }));
const reason = () => screen.getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement;
const frozen = () =>
  screen.findByRole('textbox', { name: /Frozen window at/ }) as Promise<HTMLInputElement>;

describe('E07-S08 persisted planning rules', () => {
  it('uses the refreshed decimal sign after reverting a number and leaving the field', async () => {
    const { refresh, seen } = openWithRefresh('0', 'pointComma', '0.125');
    await userEvent.type(await frozen(), ',5');
    await userEvent.keyboard('{Backspace}{Backspace}{Tab}');
    expect((await frozen()).value).toBe('0');
    expect(document.activeElement).not.toBe(await frozen());
    refresh('commaPoint', true);
    await screen.findByText(/Editing is paused/);
    refresh('commaPoint');
    await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
    await userEvent.type(await frozen(), '.125');
    await userEvent.type(reason(), 'Short freeze');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":0.125}' },
    });
  });
  it('keeps the decimal sign when typing through the saved zero after a refresh', async () => {
    const { refresh, seen } = openWithRefresh('0', 'commaPoint', '0.125');
    await userEvent.type(await frozen(), '.5');
    refresh('pointComma', true);
    await screen.findByText(/Editing is paused/);
    refresh('pointComma');
    await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
    await userEvent.clear(await frozen());
    await userEvent.type(await frozen(), '0.125');
    await userEvent.type(reason(), 'Short freeze');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":0.125}' },
    });
    expect((await frozen()).value).toBe('0,125');
  });
  it('shows the plant separators for a malformed frozen window before saving', async () => {
    const { refresh, seen } = openWithRefresh();
    await frozen();
    refresh('commaPoint');
    const input = await screen.findByDisplayValue('8.5');
    fireEvent.change(input, { target: { value: '8,25' } });
    await userEvent.type(reason(), 'Shift change');
    await save();
    const summary = await screen.findByRole('group', { name: '1 rule needs a change' });
    expect(
      within(summary).getByRole('link', { name: /Enter a number like 1,234\.5\./ }),
    ).toBeTruthy();
    expect(seen.some((r) => r.operationName === 'PlanningSaveSettings')).toBe(false);
  });
  it('updates clean numbers on refresh and keeps the draft format until save', async () => {
    const { refresh, seen } = openWithRefresh();
    expect((await frozen()).value).toBe('8,5');
    refresh('commaPoint');
    await userEvent.type(await screen.findByDisplayValue('8.5'), '5');
    await userEvent.type(reason(), 'Shift change');
    refresh('pointComma', true);
    await screen.findByText(/Editing is paused/);
    refresh('pointComma');
    await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
    expect((await frozen()).value).toBe('8.55');
    await userEvent.type(await frozen(), '0');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":8.55}' },
    });
    expect((await frozen()).value).toBe('8,55');
  });
  it('keeps the draft and reason while the shell verifies the plant again', async () => {
    const { refresh } = openWithRefresh();
    await userEvent.type(await frozen(), '5');
    await userEvent.type(reason(), 'Shift change');
    refresh('spaceComma', true);
    await screen.findByText(/Editing is paused/);
    expect(screen.getByDisplayValue('8,55')).toBeTruthy();
    expect(reason().value).toBe('Shift change');
    refresh('spaceComma');
    await waitFor(() => expect(screen.queryByText(/Editing is paused/)).toBeNull());
    expect((await frozen()).value).toBe('8,55');
    expect(reason().value).toBe('Shift change');
  });
  it('links a reason refused by the command contract and keeps the fractional draft', async () => {
    const seen = open({ PlanningSettings: () => ({ planningSettings: settings(3, '8') }) });
    const input = await frozen();
    await userEvent.type(input, ',25');
    fireEvent.change(reason(), { target: { value: 'x'.repeat(501) } });
    await save();
    const summary = await screen.findByRole('group', {
      name: 'Check the planning rules and reason',
    });
    await userEvent.click(within(summary).getByRole('link', { name: /500/ }));
    expect(document.activeElement).toBe(reason());
    expect(input.value).toBe('8,25');
    expect(seen.some((r) => r.operationName === 'PlanningSaveSettings')).toBe(false);
  });
  it('shows fractional hours in plant format and submits the edited value as a number', async () => {
    const seen = open({
      PlanningSettings: () => ({ planningSettings: settings(3, '8.1250001') }),
      PlanningSaveSettings: () => ({ planningSaveSettings: settings(4, '9.25') }),
    });
    const input = await frozen();
    expect(input.value).toBe('8,1250001');
    await userEvent.clear(input);
    await userEvent.type(input, '9,25');
    await userEvent.type(reason(), 'Cover the handover');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":9.25}' },
    });
    expect((await frozen()).value).toBe('9,25');
  });
  it('explains the tool limit and preserves a saved Yes when another rule changes', async () => {
    const saved = settings(3, '8');
    const rules = saved.rules.map((rule) =>
      rule.key === 'toolOverridesCycleTime' ? { ...rule, value: 'true', source: 'plant' } : rule,
    );
    const seen = open({
      PlanningSettings: () => ({ planningSettings: { ...saved, rules } }),
      PlanningSaveSettings: () => ({
        planningSaveSettings: {
          ...saved,
          plantVersion: 4,
          rules: rules.map((rule) => (rule.key === 'frozenHours' ? { ...rule, value: '9' } : rule)),
        },
      }),
    });
    const tool = within(
      await screen.findByRole('region', { name: 'Tool may override cycle time' }),
    );
    expect((tool.getByRole('combobox') as HTMLSelectElement).value).toBe('true');
    expect(tool.getByText(/only pieces per cycle.*seconds per cycle.*Yes/i)).toBeTruthy();
    await userEvent.clear(await frozen());
    await userEvent.type(await frozen(), '9');
    await userEvent.type(reason(), 'Extend the window');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect((tool.getByRole('combobox') as HTMLSelectElement).value).toBe('true');
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":9}' },
    });
  });
  it('keeps a tiny factor when switching to OEE and back and saving another rule', async () => {
    function withFactor(version: number, hours: string) {
      const saved = settings(version, hours);
      return {
        ...saved,
        rules: [
          ...saved.rules,
          {
            __typename: 'PlanningRule',
            key: 'planningFactor',
            value: '1e-21',
            source: 'plant',
            companyValue: null,
          },
          {
            __typename: 'PlanningRule',
            key: 'planningFactorSource',
            value: 'factor',
            source: 'plant',
            companyValue: null,
          },
        ],
      };
    }
    const seen = open({
      PlanningSettings: () => ({ planningSettings: withFactor(3, '8') }),
      PlanningSaveSettings: () => ({ planningSaveSettings: withFactor(4, '8.5') }),
    });
    const factor = within(await screen.findByRole('region', { name: 'Planning factor' }));
    const decimal = '0,000000000000000000001';
    expect(factor.getByDisplayValue(decimal)).toBeTruthy();
    const source = within(screen.getByRole('region', { name: 'What divides run time' }));
    await userEvent.selectOptions(source.getByRole('combobox'), 'oeeTarget');
    await userEvent.selectOptions(source.getByRole('combobox'), 'factor');
    expect(factor.getByDisplayValue(decimal)).toBeTruthy();
    await userEvent.type(await frozen(), ',5');
    await userEvent.type(reason(), 'Extend the window');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":8.5}' },
    });
    expect(factor.getByText(`Saved value: ${decimal} (plant).`)).toBeTruthy();
  });
  it('keeps an explicit factor removal when switching to OEE', async () => {
    const seen = open({
      PlanningSettings: () => ({
        planningSettings: {
          ...settings(3, null),
          rules: [
            {
              __typename: 'PlanningRule',
              key: 'planningFactor',
              value: '1',
              source: 'plant',
              companyValue: '0.8',
            },
            {
              __typename: 'PlanningRule',
              key: 'planningFactorSource',
              value: 'factor',
              source: 'plant',
              companyValue: null,
            },
          ],
        },
      }),
      PlanningSaveSettings: () => ({ planningSaveSettings: settings(4, null) }),
    });
    const factor = within(await screen.findByRole('region', { name: 'Planning factor' }));
    await userEvent.click(factor.getByRole('radio', { name: 'Use the company value' }));
    const source = within(screen.getByRole('region', { name: 'What divides run time' }));
    await userEvent.selectOptions(source.getByRole('combobox'), 'oeeTarget');
    await userEvent.type(reason(), 'Return to OEE');
    await save();
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"planningFactorSource":"oeeTarget","planningFactor":null}' },
    });
  });
  it('does not save a change in numeric formatting alone', async () => {
    const seen = open({
      PlanningSettings: () => ({ planningSettings: settings(3, '8') }),
      PlanningSaveSettings: () => ({ planningSaveSettings: settings(3, '8') }),
    });
    await userEvent.type(await frozen(), '.0');
    await userEvent.type(reason(), 'Same window');
    await save();
    expect(seen.some((r) => r.operationName === 'PlanningSaveSettings')).toBe(false);
    expect(await screen.findByText('Change a planning rule before saving.')).toBeTruthy();
  });
  it('can select one factor at the plant without copying the company factor into the override', async () => {
    const companyFactor = {
      __typename: 'PlanningRule',
      key: 'planningFactor',
      value: '0.8',
      source: 'company',
      companyValue: '0.8',
    };
    const seen = open({
      PlanningSettings: () => ({
        planningSettings: { ...settings(3, null), rules: [companyFactor] },
      }),
      PlanningSaveSettings: () => ({
        planningSaveSettings: {
          ...settings(4, null),
          rules: [
            companyFactor,
            {
              __typename: 'PlanningRule',
              key: 'planningFactorSource',
              value: 'factor',
              source: 'plant',
              companyValue: null,
            },
          ],
        },
      }),
    });
    const source = within(
      await screen.findByRole('region', { name: 'What divides run time' }, { timeout: 15_000 }),
    );
    await userEvent.click(source.getByRole('radio', { name: /Set for/ }));
    await userEvent.selectOptions(source.getByRole('combobox'), 'factor');
    const factor = within(screen.getByRole('region', { name: 'Planning factor' }));
    const inherit = factor.getByRole('radio', { name: 'Use the company value' });
    expect(inherit.getAttribute('aria-checked')).toBe('true');
    expect(inherit.hasAttribute('data-disabled')).toBe(false);
    await userEvent.type(reason(), 'Use the company rate');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { version: 3, changes: '{"planningFactorSource":"factor"}' },
    });
    expect(factor.getByText('Saved value: 0,8 (company).')).toBeTruthy();
  });
  it('does not expose the fixture editor on a refused read', async () => {
    open({ PlanningSettings: forbidden });
    expect(
      await screen.findByText(/You need the permission to change planning rules/),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save planning rules' })).toBeNull();
  });
  it('sends whole minutes as seconds and closes the editor when permission is revoked', async () => {
    const seen = open({
      PlanningSettings: () => ({ planningSettings: settings(3, '8') }),
      PlanningSaveSettings: forbidden,
    });
    const lock = within(await screen.findByRole('region', { name: 'Lock expiry after idle time' }));
    await userEvent.click(lock.getByRole('radio', { name: /Set for/ }));
    await userEvent.type(lock.getByRole('textbox'), '15');
    await userEvent.type(reason(), 'Release idle locks');
    await save();
    const notice = await screen.findByRole('group', { name: 'Access to planning rules changed' });
    expect(document.activeElement).toBe(notice);
    expect(screen.queryByRole('button', { name: 'Save planning rules' })).toBeNull();
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toEqual({
      input: {
        company: false,
        version: 3,
        changes: '{"softLockIdleExpiry":900}',
        reason: 'Release idle locks',
      },
    });
  });
  it('keeps the loading page busy until settings arrive', async () => {
    open({});
    expect(
      (await screen.findByText('Loading the planning rules')).closest('[aria-busy="true"]'),
    ).toBeTruthy();
  });
  it('retries a failed load and sends only the cleared override, reason and plant version', async () => {
    let failed = true;
    const seen = open({
      PlanningSettings: () => (failed ? unreachable : { planningSettings: settings(4, '0') }),
      PlanningSaveSettings: () => ({ planningSaveSettings: settings(5, null) }),
    });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    failed = false;
    await userEvent.click(retry);
    expect((await frozen()).value).toBe('0');
    const card = screen.getByRole('region', { name: 'Frozen window' });
    await userEvent.click(within(card).getByRole('radio', { name: 'Use the company value' }));
    await save();
    expect(reason().getAttribute('aria-invalid')).toBe('true');
    expect(seen.some((r) => r.operationName === 'PlanningSaveSettings')).toBe(false);
    await userEvent.type(reason(), '  Shift change  ');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.filter((r) => r.operationName === 'PlanningSaveSettings')).toEqual([
      {
        plant,
        operationName: 'PlanningSaveSettings',
        variables: {
          input: {
            company: false,
            version: 4,
            reason: 'Shift change',
            changes: '{"frozenHours":null}',
          },
        },
      },
    ]);
    expect(reason().value).toBe('');
    expect(within(card).getByText('8 h')).toBeTruthy();
  });
  it('retains the draft through a conflict and failed reload, then saves against the reloaded version', async () => {
    let reads = 0;
    const seen = open({
      PlanningSettings: () =>
        ++reads === 2
          ? unreachable
          : { planningSettings: reads === 1 ? settings(2, '12') : settings(3, '16') },
      PlanningSaveSettings: ({ input }) =>
        (input as { version: number }).version === 2
          ? new Refusal({
              message: 'Changed',
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            })
          : { planningSaveSettings: settings(4, '18') },
    });
    const input = await frozen();
    await userEvent.clear(input);
    await userEvent.type(input, '21');
    await userEvent.type(reason(), 'Trial');
    await save();
    const reload = await screen.findByRole('button', { name: /Reload planning/ });
    await userEvent.click(reload);
    await screen.findByText(/Could not reload/);
    expect(input.value).toBe('21');
    expect(reason().value).toBe('Trial');
    await userEvent.click(reload);
    await waitFor(() => expect(input.value).toBe('16'));
    await userEvent.clear(input);
    await userEvent.type(input, '18');
    await userEvent.type(reason(), 'New trial');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(
      seen.filter((r) => r.operationName === 'PlanningSaveSettings').at(-1)?.variables,
    ).toMatchObject({ input: { version: 3, changes: '{"frozenHours":18}' } });
  });
  it('keeps G1 preview saves local', async () => {
    const seen = open({}, '?preview=g1');
    expect((await frozen()).value).toBe('24');
    await save();
    await screen.findByText('Planning rules saved.', { selector: 'form p' });
    expect(seen.filter((r) => r.operationName.startsWith('Planning'))).toEqual([]);
  });
  it('lets a plant clear an override without a default and keeps the reason on a failed save', async () => {
    const data = settings(5, '9');
    const seen = open({
      PlanningSettings: () => ({
        planningSettings: {
          ...data,
          rules: data.rules.map((rule) => ({ ...rule, companyValue: null })),
        },
      }),
      PlanningSaveSettings: () => unreachable,
    });
    const card = await screen.findByRole('region', { name: 'Frozen window' });
    await userEvent.click(within(card).getByRole('radio', { name: 'Leave unset' }));
    await userEvent.type(reason(), 'Revisit during onboarding');
    await save();
    const summary = await screen.findByRole('group', { name: 'Planning rules not saved' });
    expect(document.activeElement).toBe(summary);
    expect(reason().value).toBe('Revisit during onboarding');
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject({
      input: { changes: '{"frozenHours":null}' },
    });
  });
});
