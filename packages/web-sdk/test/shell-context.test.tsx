// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { unitOf } from '@northmes/contracts';
import { MeasureText } from '@northmes/ui';
import { ShellProvider, usePlantTime, useShell } from '@northmes/web-sdk';
import { cleanup, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

const stockholm = {
  plant: 'plant-a',
  timeZone: 'Europe/Stockholm',
  presentation: { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'commaPoint' },
} as const;

it('keeps unsaved input and focus when formats arrive for the same plant', () => {
  const field = <input aria-label="Order number" />;
  const { getByRole, rerender } = render(
    <ShellProvider value={{ plant: stockholm.plant }}>{field}</ShellProvider>,
  );
  const input = getByRole('textbox');
  if (!(input instanceof HTMLInputElement)) throw new Error('Missing order number input');
  input.focus();
  input.value = 'P-37';
  rerender(<ShellProvider value={stockholm}>{field}</ShellProvider>);
  expect(getByRole('textbox')).toHaveProperty('value', 'P-37');
  expect(document.activeElement).toBe(input);
});

it('binds date, day and clock to the current plant, preserving local dates and zone options', () => {
  const { result } = renderHook(usePlantTime, {
    wrapper: ({ children }) => <ShellProvider value={stockholm}>{children}</ShellProvider>,
  });
  const time = result.current;
  const instant = '2026-10-25T23:05:00Z';
  expect(time.timeZone).toBe('Europe/Stockholm');
  expect(time.formatDate('2026-10-25')).toBe('25.10.2026');
  expect(time.formatDay(instant)).toBe('Mon 26 Oct');
  expect(time.formatTime(instant, { zoneName: 'always' })).toBe('12:05 am CET');
  expect(time.formatDateTime(Date.parse(instant))).toBe('26.10.2026 12:05 am');
  expect(time.formatDateTime('2026-10-25T00:30:00Z', { zoneName: 'never' })).toBe(
    '25.10.2026 2:30 am',
  );
});

it('provides the plant presentation to shared UI and resets formats on a plant switch', () => {
  const reading = <MeasureText value="1234.5" unit={unitOf('KILOGRAM')} />;
  const { container, rerender } = render(
    <ShellProvider value={stockholm}>{reading}</ShellProvider>,
  );
  expect(container.textContent).toBe('1,234.5 kg');
  rerender(<ShellProvider value={{ plant: 'plant-b' }}>{reading}</ShellProvider>);
  expect(container.textContent).toBe('1\u00a0234,5 kg');
});

it('rebinds the clock when the plant changes and uses UTC for a shell with no zone', () => {
  function Clock() {
    return <>{usePlantTime().formatDateTime('2026-10-25T23:05:00Z')}</>;
  }
  const { container, rerender } = render(
    <ShellProvider value={stockholm}>
      <Clock />
    </ShellProvider>,
  );
  expect(container.textContent).toBe('26.10.2026 12:05 am');
  rerender(
    <ShellProvider value={{ plant: 'plant-b', timeZone: 'Europe/Helsinki' }}>
      <Clock />
    </ShellProvider>,
  );
  expect(container.textContent).toBe('2026-10-26 01:05');
  rerender(
    <ShellProvider value={{ plant: 'plant-c' }}>
      <Clock />
    </ShellProvider>,
  );
  expect(container.textContent).toBe('2026-10-25 23:05');
});

function shellAt(plant: string) {
  return ({ children }: { children: ReactNode }) => (
    <ShellProvider value={{ plant }}>{children}</ShellProvider>
  );
}

describe('useShell', () => {
  it("E02-S05 useShell returns the state of the shell's ShellProvider", () => {
    const { result } = renderHook(() => useShell(), { wrapper: shellAt('plant-a') });

    expect(result.current.plant).toBe('plant-a');
  });

  it('E02-S05 useShell throws outside a ShellProvider', () => {
    expect(() => renderHook(() => useShell())).toThrow(
      'useShell() found no ShellProvider: render it inside the $plant route',
    );
  });
});
