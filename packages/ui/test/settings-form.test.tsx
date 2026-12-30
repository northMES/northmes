// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineSettings } from '@northmes/contracts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PresentationProvider, SettingsForm } from '../src/index.ts';

afterEach(cleanup);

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
  defaults: { clock: '24h' },
  company: { clock: '12h' },
  plant: {},
  version: 3,
} as const;

it('E06-S08 labels render from a schema built with a second Zod copy', () => {
  expect(remote.z.ZodEnum).not.toBe(z.ZodEnum);
  render(<SettingsForm {...props} save={vi.fn()} />);
  const clock = screen.getByRole('combobox', {
    name: 'Clock',
    description: 'Choose a clock. Source: company.',
  });
  expect(clock).toHaveProperty('value', '12h');
});

function submit(reason: string) {
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: reason } });
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
}

it('E06-S08 clearing a plant override previews the company value and sends a null patch with a validated reason', async () => {
  const save = vi.fn().mockResolvedValue(4);
  render(<SettingsForm {...props} plant={{ clock: '24h' }} save={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear plant value for Clock' }));
  expect(
    screen.getByRole('combobox', { description: 'Choose a clock. Source: company.' }),
  ).toHaveProperty('value', '12h');
  submit('  ');
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Enter a reason.');
  expect(document.activeElement).toBe(screen.getByLabelText('Reason'));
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
