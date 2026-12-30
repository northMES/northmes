// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineSettings } from '@northmes/contracts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PresentationProvider, SettingsForm } from '../src/index.ts';

afterEach(cleanup);

it('E06-S08 custom controls share override editing, validation and the scoped command', async () => {
  const save = vi.fn().mockResolvedValue(4);
  render(
    <SettingsForm {...props} save={save}>
      {(editor) => (
        <>
          <button type="button" onClick={() => editor.change('clock', '24h')}>
            Use 24 hours ({editor.sources.clock})
          </button>
          <input
            aria-label="Why"
            value={editor.reason}
            onChange={(e) => editor.setReason(e.target.value)}
          />
          <button type="button" onClick={() => void editor.submit()}>
            Apply
          </button>
          {editor.error?.message}
        </>
      )}
    </SettingsForm>,
  );
  fireEvent.click(screen.getByText('Use 24 hours (company)'));
  fireEvent.click(screen.getByText('Apply'));
  await screen.findByText('Enter a reason.');
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText('Use 24 hours (plant)')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Why'), { target: { value: '  Night shift  ' } });
  fireEvent.click(screen.getByText('Apply'));
  await vi.waitFor(() =>
    expect(save).toHaveBeenCalledExactlyOnceWith({
      company: false,
      version: 3,
      changes: '{"clock":"24h"}',
      reason: 'Night shift',
    }),
  );
  expect(screen.getByLabelText('Why')).toHaveProperty('value', '');
});

// The CommonJS and ESM builds have separate constructors, like two remote bundles.
import remote = require('zod');
const definition = defineSettings({
  clock: remote.z.enum(['12h', '24h']).optional().meta({
    label: 'Clock',
    description: 'Choose a clock.',
  }),
});
const command = {
  fields: z.object({
    company: z.boolean(),
    version: z.int32().nonnegative(),
    changes: z.string(),
    reason: z.string().trim().min(1, 'Enter a reason.'),
  }),
};
const props = {
  definition,
  command,
  scope: 'plant',
  scopeKey: 'plant-a',
  settingsKey: 'core.presentation',
  defaults: { clock: '24h' },
  company: { clock: '12h' },
  companyVersion: 1,
  plant: {},
  version: 3,
} as const;

it('E06-S08 built-in settings controls and actions follow the station target size', () => {
  const rules = defineSettings({
    ...definition.shape,
    enabled: z.boolean().meta({ label: 'Enabled', description: 'Enable rules.' }),
  });
  const form = { ...props, definition: rules, plant: { enabled: true }, save: vi.fn() };
  const view = render(<SettingsForm {...form} />);
  screen.getByRole('form').style.setProperty('--nm-target-min', '44px');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Enabled' }));
  view.rerender(<SettingsForm {...form} version={4} />);
  const actions = screen.getAllByRole('button');
  expect(actions).toHaveLength(3);
  for (const control of [
    screen.getByRole('checkbox'),
    screen.getByRole('combobox'),
    screen.getByLabelText('Reason'),
    ...actions,
  ]) {
    const style = getComputedStyle(control);
    expect(style.minWidth).toBe('44px');
    expect(style.minHeight).toBe('44px');
  }
});

it('E06-S08 labels render from a schema built with a second Zod copy', () => {
  expect(remote.z.ZodEnum).not.toBe(z.ZodEnum);
  render(<SettingsForm {...props} save={vi.fn()} />);
  const clock = screen.getByRole('combobox', {
    name: 'Clock',
    description: 'Choose a clock. Source: company.',
  });
  expect(clock).toHaveProperty('value', '12h');
});

it('E06-S08 a different settings definition at the same plant starts with its own values and no draft', () => {
  const save = vi.fn();
  const view = render(<SettingsForm {...props} save={save} />);
  fireEvent.change(screen.getByLabelText('Clock'), { target: { value: '24h' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Old settings' } });
  view.rerender(<SettingsForm {...props} settingsKey="plugin.clock" save={save} />);
  expect(screen.getByLabelText('Clock')).toHaveProperty('value', '12h');
  expect(screen.getByLabelText('Reason')).toHaveProperty('value', '');
  expect(screen.getByRole('button', { name: 'Save settings' })).toHaveProperty('disabled', true);
});

function submit(reason: string) {
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: reason } });
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
}

it('E06-S08 settings named reason and error stay distinct from the command reason and the alert', async () => {
  const rules = defineSettings({
    reason: z
      .string()
      .min(2, 'Use two letters.')
      .meta({ label: 'Reason code', description: 'Default reason.' }),
    error: z.string().meta({ label: 'Error code', description: 'Default error.' }),
  });
  const save = vi.fn().mockResolvedValue(4);
  render(
    <SettingsForm
      {...props}
      definition={rules}
      defaults={{ reason: 'AB', error: 'CD' }}
      company={{}}
      save={save}
    />,
  );
  const code = screen.getByLabelText('Reason code');
  const reason = screen.getByLabelText('Reason');
  const error = screen.getByLabelText('Error code');
  expect(reason).not.toBe(code);
  fireEvent.change(code, { target: { value: 'A' } });
  submit('');
  const alert = await screen.findByRole('alert');
  expect(alert.id).not.toBe(error.id);
  await vi.waitFor(() => expect(document.activeElement).toBe(code));
  expect(reason.getAttribute('aria-invalid')).toBe('false');
  fireEvent.change(code, { target: { value: 'EF' } });
  submit('');
  await screen.findByText('Enter a reason.');
  await vi.waitFor(() => expect(document.activeElement).toBe(reason));
  expect(code.getAttribute('aria-invalid')).toBe('false');
  submit('New code');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenCalledExactlyOnceWith({
    company: false,
    version: 3,
    changes: '{"reason":"EF"}',
    reason: 'New code',
  });
});

it('E06-S08 a clean refresh advances values and version and ignores an older response', async () => {
  const save = vi.fn().mockResolvedValue(6);
  const view = render(<SettingsForm {...props} save={save} />);
  view.rerender(<SettingsForm {...props} version={5} plant={{ clock: '24h' }} save={save} />);
  expect(screen.getByLabelText('Clock')).toHaveProperty('value', '24h');
  view.rerender(<SettingsForm {...props} version={4} save={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear plant value for Clock' }));
  submit('Use company clock');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenCalledExactlyOnceWith({
    company: false,
    version: 5,
    changes: '{"clock":null}',
    reason: 'Use company clock',
  });
});

it('E06-S08 clearing a plant override previews and validates the latest company value after out-of-order refreshes', async () => {
  const save = vi.fn().mockResolvedValue(6);
  const rules = defineSettings({
    clock: z.enum(['12h', '24h']).meta({ label: 'Clock', description: 'Clock style.' }),
  });
  const form = { ...props, definition: rules, defaults: {}, save };
  const view = render(<SettingsForm {...form} company={{}} />);
  view.rerender(<SettingsForm {...form} version={5} plant={{ clock: '24h' }} company={{}} />);
  // The company changes without a plant write. A slower response then arrives for both scopes.
  view.rerender(<SettingsForm {...form} version={5} plant={{ clock: '24h' }} companyVersion={3} />);
  view.rerender(<SettingsForm {...form} version={4} companyVersion={2} company={{}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear plant value for Clock' }));
  expect(
    screen.getByRole('combobox', { description: 'Clock style. Source: company.' }),
  ).toHaveProperty('value', '12h');
  submit('Use company clock');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenCalledExactlyOnceWith({
    company: false,
    version: 5,
    changes: '{"clock":null}',
    reason: 'Use company clock',
  });
});

it('E06-S08 custom controls show the latest inherited clock after clearing a plant override', () => {
  const save = vi.fn();
  const form = (companyVersion: number, clock: '12h' | '24h') => (
    <SettingsForm
      {...props}
      plant={{ clock: '24h' }}
      company={{ clock }}
      companyVersion={companyVersion}
      save={save}
    >
      {(editor) => (
        <button type="button" onClick={() => editor.change('clock', null)}>
          {String(editor.values?.clock)} ({editor.sources.clock})
        </button>
      )}
    </SettingsForm>
  );
  const view = render(form(1, '24h'));
  fireEvent.click(screen.getByRole('button'));
  view.rerender(form(3, '12h'));
  view.rerender(form(2, '24h'));
  expect(screen.getByRole('button').textContent).toBe('12h (company)');
});

it('E06-S08 an undefined custom selection clears the override without copying the company value', async () => {
  const save = vi.fn().mockResolvedValue(4);
  render(
    <SettingsForm {...props} plant={{ clock: '24h' }} save={save}>
      {(editor) => (
        <>
          <button
            type="button"
            onClick={() => {
              editor.change('clock', undefined);
              editor.setReason('Inherit');
            }}
          >
            Clear
          </button>
          <button type="button" disabled={!editor.changed} onClick={() => void editor.submit()}>
            Apply
          </button>
        </>
      )}
    </SettingsForm>,
  );
  fireEvent.click(screen.getByText('Clear'));
  fireEvent.click(screen.getByText('Apply'));
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].changes).toBe('{"clock":null}');
  fireEvent.click(screen.getByText('Clear'));
  expect(screen.getByText('Apply')).toHaveProperty('disabled', true);
});

it('E06-S08 a newer version leaves a dirty draft visible and blocks stale saves until the user reloads', () => {
  const save = vi.fn();
  const view = render(<SettingsForm {...props} save={save} />);
  fireEvent.change(screen.getByLabelText('Clock'), { target: { value: '24h' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Keep this draft' } });
  view.rerender(<SettingsForm {...props} version={5} plant={{ clock: '12h' }} save={save} />);
  expect(screen.getByRole('alert').textContent).toContain('Settings changed');
  expect(screen.getByLabelText('Clock')).toHaveProperty('value', '24h');
  expect(screen.getByLabelText('Reason')).toHaveProperty('value', 'Keep this draft');
  expect(screen.getByRole('button', { name: 'Save settings' })).toHaveProperty('disabled', true);
  fireEvent.submit(screen.getByRole('form'));
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft and reload' }));
  expect(screen.getByLabelText('Clock')).toHaveProperty('value', '12h');
  expect(screen.getByLabelText('Reason')).toHaveProperty('value', '');
  expect(save).not.toHaveBeenCalled();
});

it('E06-S08 custom controls cannot edit or reset a draft during submission', async () => {
  const pending = Promise.withResolvers<number>();
  const save = vi.fn(() => pending.promise);
  render(
    <SettingsForm {...props} save={save}>
      {(editor) => (
        <>
          <button
            type="button"
            onClick={() => {
              editor.change('clock', '24h');
              editor.setReason('Night shift');
            }}
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => {
              void editor.submit();
              editor.change('clock', '12h');
              editor.setReason('Another shift');
            }}
          >
            Apply
          </button>
          <button type="button" onClick={editor.reset}>
            Reset
          </button>
          <output>
            {editor.busy ? 'Saving' : 'Ready'}: {String(editor.values.clock)} ({editor.reason})
          </output>
        </>
      )}
    </SettingsForm>,
  );
  fireEvent.click(screen.getByText('Edit'));
  fireEvent.click(screen.getByText('Apply'));
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(screen.getByRole('status').textContent).toBe('Saving: 24h (Night shift)');
  fireEvent.click(screen.getByText('Reset'));
  expect(screen.getByRole('status').textContent).toBe('Saving: 24h (Night shift)');
  pending.reject(new Error('Save refused'));
  await screen.findByText('Ready: 24h (Night shift)');
  fireEvent.click(screen.getByText('Reset'));
  expect(screen.getByRole('status').textContent).toBe('Ready: 12h ()');
});

it('E06-S08 a late save response cannot roll back a newer refresh', async () => {
  const pending = Promise.withResolvers<number>();
  const save = vi.fn(() => pending.promise);
  const view = render(<SettingsForm {...props} save={save} />);
  fireEvent.change(screen.getByLabelText('Clock'), { target: { value: '24h' } });
  submit('Set clock');
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  view.rerender(<SettingsForm {...props} version={5} plant={{ clock: '12h' }} save={save} />);
  pending.resolve(4);
  await screen.findByText('Settings saved.');
  expect(screen.getByLabelText('Clock')).toHaveProperty('value', '12h');
});

it('E06-S08 validates required inherited settings but saves and clears only the plant override', async () => {
  const rules = defineSettings({
    clock: remote.z.enum(['12h', '24h']).meta({ label: 'Clock', description: 'Clock style.' }),
    unit: z.string().meta({ label: 'Unit', description: 'Display unit.' }),
  });
  const save = vi.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(5);
  render(<SettingsForm {...props} definition={rules} defaults={{ unit: 'kg' }} save={save} />);
  fireEvent.change(screen.getByLabelText('Clock'), { target: { value: '24h' } });
  submit('Set clock');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenNthCalledWith(1, {
    company: false,
    version: 3,
    changes: '{"clock":"24h"}',
    reason: 'Set clock',
  });
  expect(
    screen.getByRole('textbox', { name: 'Unit', description: 'Display unit. Source: default.' }),
  ).toHaveProperty('value', 'kg');
  fireEvent.click(screen.getByRole('button', { name: 'Clear plant value for Clock' }));
  submit('Inherit');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenNthCalledWith(2, {
    company: false,
    version: 4,
    changes: '{"clock":null}',
    reason: 'Inherit',
  });
  expect(
    screen.getByRole('combobox', { description: 'Clock style. Source: company.' }),
  ).toHaveProperty('value', '12h');
});

it('E06-S08 clearing a plant override previews the company value and sends a null patch with a validated reason', async () => {
  const save = vi.fn().mockResolvedValue(4);
  render(<SettingsForm {...props} plant={{ clock: '24h' }} save={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear plant value for Clock' }));
  expect(
    screen.getByRole('combobox', { description: 'Choose a clock. Source: company.' }),
  ).toHaveProperty('value', '12h');
  submit('  ');
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Enter a reason.');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Reason')));
  expect(save).not.toHaveBeenCalled();
  submit('  Follow company  ');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenCalledExactlyOnceWith({
    company: false,
    version: 3,
    changes: '{"clock":null}',
    reason: 'Follow company',
  });
});

it('E06-S08 serializes a patch in definition order even when a clear comes first', async () => {
  const save = vi.fn().mockResolvedValue(4);
  const rules = defineSettings({
    source: z.string().meta({ label: 'Source', description: 'Rate source.' }),
    factor: z.number().optional().meta({ label: 'Factor', description: 'Rate factor.' }),
  });
  render(
    <SettingsForm
      {...props}
      definition={rules}
      company={{}}
      defaults={{ source: 'factor' }}
      plant={{ factor: 1 }}
      save={save}
    />,
  );
  fireEvent.click(screen.getByText('Clear plant value for Factor'));
  fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'none' } });
  submit('Disable rate');
  await screen.findByText('Settings saved.');
  expect(save.mock.calls[0][0].changes).toBe('{"source":"none","factor":null}');
});

it('E06-S08 focuses a safe save error even when telemetry receives the cause', async () => {
  const cause = new Error('internal detail');
  const report = vi.fn();
  render(<SettingsForm {...props} save={vi.fn().mockRejectedValue(cause)} onSaveError={report} />);
  fireEvent.change(screen.getByLabelText('Clock'), { target: { value: '24h' } });
  submit('Set clock');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not save settings. Your entries are kept.');
  await vi.waitFor(() => expect(document.activeElement).toBe(alert));
  expect(report).toHaveBeenCalledExactlyOnceWith(cause);
});

it('E06-S08 a rejected command preserves the draft for retry without showing internal errors', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('internal detail')).mockResolvedValue(4);
  render(<SettingsForm {...props} save={save} />);
  const clock = screen.getByLabelText('Clock');
  fireEvent.change(clock, { target: { value: '24h' } });
  submit('Set clock');
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Could not save settings. Your entries are kept.',
  );
  expect(clock).toHaveProperty('value', '24h');
  expect(screen.getByLabelText('Reason')).toHaveProperty('value', 'Set clock');
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenNthCalledWith(2, {
    company: false,
    version: 3,
    changes: '{"clock":"24h"}',
    reason: 'Set clock',
  });
});

it('E06-S08 switching plants discards the previous plant draft and shows the default when company has no override', () => {
  const save = vi.fn();
  const view = render(<SettingsForm {...props} save={save} />);
  fireEvent.change(screen.getByLabelText('Clock'), { target: { value: '24h' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Old plant' } });
  view.rerender(<SettingsForm {...props} scopeKey="plant-b" company={{}} save={save} />);
  expect(
    screen.getByRole('combobox', { description: 'Choose a clock. Source: default.' }),
  ).toHaveProperty('value', '24h');
  expect(screen.getByLabelText('Reason')).toHaveProperty('value', '');
  expect(screen.getByRole('button', { name: 'Save settings' })).toHaveProperty('disabled', true);
});

it('E06-S08 a company edit ignores plant values, preserves the company id and uses the committed version for a clear', async () => {
  const save = vi.fn().mockResolvedValue(8);
  const fields = command.fields.extend({ companyId: z.string().min(1) });
  render(
    <SettingsForm
      {...props}
      companyId="a"
      command={{ fields }}
      scope="company"
      plant={{ clock: '24h' }}
      save={save}
    />,
  );
  const clock = screen.getByRole('combobox', { name: 'Clock' });
  expect(clock).toHaveProperty('value', '12h');
  fireEvent.change(clock, { target: { value: '24h' } });
  submit('Set clock');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenNthCalledWith(1, {
    company: true,
    companyId: 'a',
    version: 3,
    changes: '{"clock":"24h"}',
    reason: 'Set clock',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Clear company value for Clock' }));
  expect(
    screen.getByRole('combobox', { description: 'Choose a clock. Source: default.' }),
  ).toHaveProperty('value', '24h');
  submit('Use default');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenNthCalledWith(2, {
    company: true,
    companyId: 'a',
    version: 8,
    changes: '{"clock":null}',
    reason: 'Use default',
  });
});

it('E06-S08 refuses invalid hours at the field and saves only typed planning overrides', async () => {
  const rules = defineSettings({
    hours: z
      .number()
      .min(0, 'Use positive hours.')
      .optional()
      .meta({ label: 'Hours', description: 'Time window.' }),
    enabled: z.boolean().optional().meta({ label: 'Enabled', description: 'Enable rules.' }),
    fields: z
      .array(z.enum(['job', 'end']))
      .optional()
      .meta({ label: 'Fields', description: 'Ordered fields.' }),
    other: z.string().optional().meta({ label: 'Other', description: 'Another field.' }),
  });
  const save = vi.fn().mockResolvedValue(4);
  render(
    <SettingsForm
      {...props}
      definition={rules}
      defaults={{ enabled: true, other: 'keep' }}
      company={{ hours: 1, fields: ['end'] }}
      save={save}
    />,
  );
  const hours = screen.getByLabelText('Hours');
  fireEvent.change(hours, { target: { value: '-2' } });
  submit('Change rules');
  await screen.findByRole('alert');
  expect(hours.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByRole('textbox', { description: /Use positive hours/ })).toBe(hours);
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(hours, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Enabled' }));
  fireEvent.change(screen.getByLabelText('Fields'), { target: { value: 'job\nend' } });
  submit('Change rules');
  await screen.findByText('Settings saved.');
  expect(JSON.parse(save.mock.calls[0][0].changes)).toEqual({
    hours: 0,
    enabled: false,
    fields: ['job', 'end'],
  });
});

it('E06-S08 restoring the displayed hours keeps their full precision out of another edit', async () => {
  const rules = defineSettings({
    hours: z.number().meta({ label: 'Hours', description: 'Time window.' }),
    enabled: z.boolean().meta({ label: 'Enabled', description: 'Enable rules.' }),
  });
  const save = vi.fn().mockResolvedValue(4);
  render(
    <SettingsForm
      {...props}
      definition={rules}
      defaults={{ enabled: false }}
      company={{}}
      plant={{ hours: 8.1250001 }}
      save={save}
    />,
  );
  const hours = screen.getByLabelText<HTMLInputElement>('Hours');
  const original = hours.value;
  fireEvent.change(hours, { target: { value: '9' } });
  fireEvent.change(hours, { target: { value: original } });
  fireEvent.click(screen.getByLabelText('Enabled'));
  submit('Enable rules');
  await screen.findByText('Settings saved.');
  expect(save.mock.calls[0][0].changes).toBe('{"enabled":true}');
  expect(hours.value).toBe('8,1250001');
});

it('E06-S08 a decimal entered as 1,234 keeps its meaning when the presentation changes', async () => {
  const save = vi.fn().mockResolvedValue(4);
  const rules = defineSettings({
    factor: z.number().meta({ label: 'Factor', description: 'Planning factor.' }),
  });
  const editor = (numberFormat: 'spaceComma' | 'commaPoint') => (
    <PresentationProvider
      value={{ timeZone: 'UTC', dateFormat: 'iso', hourCycle: 'h23', numberFormat }}
    >
      <SettingsForm
        {...props}
        definition={rules}
        defaults={{ factor: 1 }}
        company={{}}
        save={save}
      />
    </PresentationProvider>
  );
  const view = render(editor('spaceComma'));
  fireEvent.change(screen.getByLabelText('Factor'), { target: { value: '1,234' } });
  view.rerender(editor('commaPoint'));
  submit('New factor');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenCalledExactlyOnceWith({
    company: false,
    version: 3,
    changes: '{"factor":1.234}',
    reason: 'New factor',
  });
  expect(screen.getByLabelText('Factor')).toHaveProperty('value', '1.234');
});

it('E06-S08 keeps tiny settings distinct from an explicit change to zero', async () => {
  const save = vi.fn().mockResolvedValue(4);
  const rules = defineSettings({
    hours: z.number().meta({ label: 'Hours', description: 'Time window.' }),
  });
  render(
    <SettingsForm
      {...props}
      definition={rules}
      defaults={{}}
      company={{}}
      plant={{ hours: 1e-21 }}
      save={save}
    />,
  );
  const hours = screen.getByLabelText('Hours');
  expect(hours).toHaveProperty('value', '0,000000000000000000001');
  fireEvent.change(hours, { target: { value: '0' } });
  submit('Remove window');
  await screen.findByText('Settings saved.');
  expect(save.mock.calls[0][0].changes).toBe('{"hours":0}');
});

it('E06-S08 displays and parses a planning factor with the selected number format', async () => {
  const save = vi.fn().mockResolvedValue(4);
  const rules = defineSettings({
    factor: z.number().optional().meta({ label: 'Factor', description: 'Planning factor.' }),
  });
  render(
    <PresentationProvider
      value={{ timeZone: 'UTC', dateFormat: 'iso', hourCycle: 'h23', numberFormat: 'pointComma' }}
    >
      <SettingsForm
        {...props}
        definition={rules}
        defaults={{ factor: 1.5 }}
        company={{}}
        save={save}
      />
    </PresentationProvider>,
  );
  const factor = screen.getByLabelText('Factor');
  expect(factor).toHaveProperty('value', '1,5');
  fireEvent.change(factor, { target: { value: '1.2' } });
  submit('New factor');
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Enter a number like 1.234,5.',
  );
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(factor, { target: { value: '1,2' } });
  submit('New factor');
  await screen.findByText('Settings saved.');
  expect(save).toHaveBeenCalledExactlyOnceWith({
    company: false,
    version: 3,
    changes: '{"factor":1.2}',
    reason: 'New factor',
  });
});
