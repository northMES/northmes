// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  DEFAULT_PRESENTATION,
  dateFormatHint,
  formatIsoWeek,
  formatPlantDate,
  formatPlantDay,
  parsePlantDate,
} from '@northmes/contracts/format';
import { expect, it } from 'vitest';

it.each([
  ['iso', '2026-10-25', 'YYYY-MM-DD'],
  ['dmyDot', '25.10.2026', 'DD.MM.YYYY'],
  ['dmySlash', '25/10/2026', 'DD/MM/YYYY'],
  ['mdySlash', '10/25/2026', 'MM/DD/YYYY'],
] as const)(
  'E04-S07 %s dates accept their displayed layout and ISO on either side of the date line',
  (dateFormat, display, hint) => {
    for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const p = { ...DEFAULT_PRESENTATION, dateFormat, timeZone };
      expect(formatPlantDate('2026-10-25', p)).toBe(display);
      expect(dateFormatHint(p)).toBe(hint);
      expect(parsePlantDate(display, p)).toBe('2026-10-25');
      expect(parsePlantDate('2026-10-25', p)).toBe('2026-10-25');
    }
  },
);

it('E04-S07 refuses impossible dates and reversed month/day input', () => {
  const p = { ...DEFAULT_PRESENTATION, dateFormat: 'mdySlash' } as const;
  for (const text of ['2026-02-31', '02/29/2025', '25/10/2026', '10.25.2026']) {
    expect(() => parsePlantDate(text, p)).toThrow('MM/DD/YYYY');
  }
  expect(parsePlantDate('02/29/2024', p)).toBe('2024-02-29');
});

it('TIME6 uses the plant date after local midnight', () => {
  const p = { ...DEFAULT_PRESENTATION, timeZone: 'Europe/Stockholm' };
  expect(formatPlantDate('2026-10-27T23:30Z', p)).toBe('2026-10-28');
  expect(formatPlantDay('2026-11-02T23:30Z', p)).toBe('Tue 3 Nov');
});

it.each([
  ['2027-01-01', '2026-W53', 'W53'],
  ['2027-01-04', '2027-W01', 'W01'],
  ['2024-12-30', '2025-W01', 'W01'],
  ['2021-01-03', '2020-W53', 'W53'],
])('E04-S07 labels %s by ISO week year', (date, full, short) => {
  expect(formatIsoWeek(date, { withYear: true })).toBe(full);
  expect(formatIsoWeek(date, { withYear: false })).toBe(short);
});
