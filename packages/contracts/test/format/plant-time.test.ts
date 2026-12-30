// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  DEFAULT_PRESENTATION,
  formatPlantDateTime,
  formatPlantTime,
  parsePlantTime,
} from '@northmes/contracts/format';
import { expect, it } from 'vitest';

const plant = { ...DEFAULT_PRESENTATION, timeZone: 'Europe/Stockholm' };
const twelve = { ...plant, hourCycle: 'h12' } as const;

it.each([
  ['Europe/Stockholm', '02:30 CEST', '02:30 CET'],
  ['Europe/Helsinki', '03:30 EEST', '03:30 EET'],
])('TIME6 distinguishes both occurrences of the repeated hour in %s', (timeZone, first, second) => {
  const p = { ...plant, timeZone };
  expect(formatPlantTime('2026-10-25T00:30Z', p)).toBe(first);
  expect(formatPlantTime('2026-10-25T01:30Z', p)).toBe(second);
});

it('TIME6 respects explicit zone labels and the chosen clock across midnight', () => {
  expect(formatPlantTime('2026-10-25T00:30Z', plant, { zoneName: 'never' })).toBe('02:30');
  expect(formatPlantTime('2026-10-25T13:05Z', plant)).toBe('14:05');
  expect(formatPlantTime('2026-10-25T13:05Z', twelve)).toBe('2:05 pm');
  expect(formatPlantTime('2026-10-25T23:05Z', plant)).toBe('00:05');
  expect(formatPlantDateTime('2026-10-25T23:05Z', twelve, { zoneName: 'always' })).toBe(
    '2026-10-26 12:05 am CET',
  );
});

it.each([
  ['12:05 am', '00:05'],
  ['12:05 pm', '12:05'],
  ['2:05 pm', '14:05'],
  ['14:05', '14:05'],
])('E04-S07 reads %s on a twelve-hour clock', (display, iso) => {
  expect(parsePlantTime(display, twelve)).toBe(iso);
  expect(formatPlantTime(iso, twelve)).toBe(display === '14:05' ? '2:05 pm' : display);
  expect(parsePlantTime(iso, plant)).toBe(iso);
});

it('E04-S07 refuses invalid wall clocks and day periods on a 24-hour clock', () => {
  for (const text of ['24:00', '00:05 pm', '13:00 am', '12:60', '14:05Z']) {
    expect(() => parsePlantTime(text, twelve)).toThrow(RangeError);
  }
  expect(() => parsePlantTime('2:05 pm', plant)).toThrow('HH:mm');
});
