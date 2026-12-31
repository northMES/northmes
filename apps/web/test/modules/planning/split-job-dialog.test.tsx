// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { ShellProvider } from '@northmes/web-sdk';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SplitJobDialog } from '../../../src/modules/planning/screens/gantt/split-job-dialog.tsx';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';

afterEach(cleanup);

it('E08-S08 shows the expected separators when a split uses the wrong decimal sign', async () => {
  const add = vi.fn();
  render(
    <ShellProvider
      value={{
        plant: 'works/mill',
        presentation: { numberFormat: 'commaPoint', dateFormat: 'iso', hourCycle: 'h23' },
      }}
    >
      <SplitJobDialog number="42.10" quantity="120" onAdd={add} onClose={vi.fn()} />
    </ShellProvider>,
  );
  const user = userEvent.setup();
  const field = screen.getByLabelText('Quantity for new job');
  await user.type(field, '12,5{Enter}');
  expect(add).not.toHaveBeenCalled();
  expect(screen.getByText('Enter a number like 1,234.5.')).toBeTruthy();
  await user.clear(field);
  await user.type(field, '12.5{Enter}');
  expect(add).toHaveBeenCalledWith('12.5');
});

it('E08-S08 announces settled remainders and replaces pending speech when availability changes', async () => {
  vi.useFakeTimers();
  try {
    const props = { number: '42.10', quantity: '1000', onAdd: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<SplitJobDialog {...props} />);
    const field = screen.getByLabelText('Quantity for new job');
    const spoken = () => document.getElementById(politeRegionId)?.textContent;
    const enter = (value: string) => fireEvent.change(field, { target: { value } });
    enter('1');
    await vi.advanceTimersByTimeAsync(100);
    enter('12');
    await vi.advanceTimersByTimeAsync(100);
    expect(spoken() || '').toBe('');
    enter('123');
    await vi.advanceTimersByTimeAsync(500);
    expect(spoken()).toBe('Remaining on 42.10: 877');
    expect(screen.getByRole('dialog').querySelector('[role="status"]')).toBeNull();
    enter('124');
    rerender(<SplitJobDialog {...props} unavailable="The job changed." />);
    expect(screen.getByRole('dialog').textContent).toContain('The job changed.');
    await vi.advanceTimersByTimeAsync(1000);
    expect(spoken()).toBe('The job changed.');
    rerender(<SplitJobDialog {...props} />);
    await vi.advanceTimersByTimeAsync(500);
    expect(spoken()).toBe('Remaining on 42.10: 876');
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the original split format when the plant settings refresh during entry', async () => {
  const add = vi.fn();
  const editor = (numberFormat: 'commaPoint' | 'pointComma') => (
    <ShellProvider
      value={{
        plant: 'works/mill',
        presentation: { numberFormat, dateFormat: 'iso', hourCycle: 'h23' },
      }}
    >
      <SplitJobDialog number="42.10" quantity="3000.000001" onAdd={add} onClose={vi.fn()} />
    </ShellProvider>
  );
  const { rerender } = render(editor('pointComma'));
  const user = userEvent.setup();
  const field = screen.getByLabelText('Quantity for new job');
  await user.type(field, '1.234');
  rerender(editor('commaPoint'));
  await user.type(field, ',5');
  expect(screen.getByText('Remaining on 42.10: 1.765,500001')).toBeTruthy();
  await user.keyboard('{Enter}');
  expect(add).toHaveBeenCalledWith('1234.5');
});

it('TC6 keeps a positive remainder even when two quantities round to the same floating point number', async () => {
  const add = vi.fn();
  render(
    <SplitJobDialog number="42.10" quantity="999999999999.999999" onAdd={add} onClose={vi.fn()} />,
  );
  const user = userEvent.setup();
  const field = screen.getByLabelText('Quantity for new job');
  const submit = screen.getByRole('button', { name: 'Add to draft' });
  await user.type(field, '999999999999.999999');
  expect(submit.hasAttribute('disabled')).toBe(true);
  await user.keyboard('{Backspace}8');
  expect(screen.getByText('Remaining on 42.10: 0,000001')).toBeTruthy();
  await user.keyboard('{Enter}');
  expect(add).toHaveBeenCalledWith('999999999999.999998');
});
