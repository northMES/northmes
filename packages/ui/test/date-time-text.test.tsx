// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DateTimeText, PresentationProvider, usePresentation } from '../src/index.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('uses the default presentation without inventing a plant zone outside the provider', () => {
  const { result } = renderHook(usePresentation);
  expect(result.current).toEqual({
    dateFormat: 'iso',
    hourCycle: 'h23',
    numberFormat: 'spaceComma',
  });
});

it('shows an instant in UTC with default settings when there is no plant', () => {
  const { getByRole } = render(<DateTimeText value="2026-10-25T14:05:00+01:00" />);
  expect(getByRole('time').textContent).toBe('2026-10-25 13:05');
});

const plant = {
  timeZone: 'Europe/Stockholm',
  dateFormat: 'dmyDot',
  hourCycle: 'h12',
  numberFormat: 'commaPoint',
} as const;

it('uses the plant date and clock without a label in the same zone even at a clock change', () => {
  vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Europe/Stockholm');
  const { getByRole } = render(
    <PresentationProvider value={plant}>
      <DateTimeText value="2026-10-25T00:30:00Z" />
    </PresentationProvider>,
  );
  expect(getByRole('time').textContent).toBe('25.10.2026 2:30 am');
});

it('omits the zone label when the browser uses an alias for the plant zone', () => {
  vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Asia/Calcutta');
  const { getByRole } = render(
    <PresentationProvider value={{ ...plant, timeZone: 'Asia/Kolkata' }}>
      <DateTimeText value="2026-10-25T00:30:00Z" />
    </PresentationProvider>,
  );
  expect(getByRole('time').textContent).toBe('25.10.2026 6:00 am');
});

it('labels different zones even when their offsets currently match', () => {
  vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Africa/Lagos');
  const { getByRole } = render(
    <PresentationProvider value={plant}>
      <DateTimeText value="2026-10-25T23:05:00Z" />
    </PresentationProvider>,
  );
  expect(getByRole('time').textContent).toBe('26.10.2026 12:05 am CET');
});

it('labels plant time for a browser in another zone and keeps the original instant', () => {
  vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('UTC');
  const { getByRole } = render(
    <PresentationProvider value={plant}>
      <DateTimeText value={Date.parse('2026-10-25T23:05:00Z')} />
    </PresentationProvider>,
  );
  const time = getByRole('time');
  expect(time.textContent).toBe('26.10.2026 12:05 am CET');
  expect(time.getAttribute('datetime')).toBe('2026-10-25T23:05:00.000Z');
});
