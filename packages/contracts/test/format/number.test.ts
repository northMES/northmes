// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { unitOf } from '@northmes/contracts';
import {
  DEFAULT_PRESENTATION,
  formatMeasure,
  formatNumber,
  formatQuantity,
  measureAccessibleName,
  parseDecimal,
  parseNumber,
  parseQuantity,
} from '@northmes/contracts/format';
import { expect, it } from 'vitest';

it.each([
  ['spaceComma', '1\u00a0234,5'],
  ['commaPoint', '1,234.5'],
  ['pointComma', '1.234,5'],
] as const)(
  'E04-S07 groups four digits and drops trailing zeros under %s',
  (numberFormat, expected) => {
    expect(formatNumber(1234.5, { ...DEFAULT_PRESENTATION, numberFormat }, { decimals: 3 })).toBe(
      expected,
    );
  },
);

it('E04-S07 rounds decimal strings without losing digits before rounding', () => {
  expect(formatNumber(-0.5, DEFAULT_PRESENTATION, { decimals: 2 })).toBe('-0,5');
  expect(formatNumber('999999999999.999499', DEFAULT_PRESENTATION, { decimals: 3 })).toBe(
    '999\u00a0999\u00a0999\u00a0999,999',
  );
  expect(formatQuantity('123456789012.123456', 'KILOGRAM', DEFAULT_PRESENTATION)).toBe(
    '123\u00a0456\u00a0789\u00a0012,123456 kg',
  );
});

it('E04-S07 rejects decimal strings that would display as infinity', () => {
  const overflow = '9'.repeat(310);
  expect(() => formatNumber(overflow, DEFAULT_PRESENTATION)).toThrow(RangeError);
  expect(() => formatNumber(`-${overflow}`, DEFAULT_PRESENTATION)).toThrow(RangeError);
});

it('E04-S07 uses catalog precision and names for measures', () => {
  const kg = unitOf('KILOGRAM');
  expect(formatMeasure(12.4999, kg, DEFAULT_PRESENTATION)).toBe('12,5 kg');
  expect(measureAccessibleName(12.4999, kg, DEFAULT_PRESENTATION)).toBe('12,5 Kilograms');
});

it.each([
  ['spaceComma', '1 234,5'],
  ['spaceComma', '1\u00a0234.5'],
  ['spaceComma', '1234,5'],
  ['commaPoint', '1,234.5'],
  ['pointComma', '1.234,5'],
] as const)('E04-S07 reads %s input %s', (numberFormat, text) => {
  expect(parseNumber(text, { ...DEFAULT_PRESENTATION, numberFormat })).toBe(1234.5);
});

it('E04-S07 reads the pilot decimal comma and explains malformed groups under commaPoint', () => {
  expect(parseNumber('12,5', DEFAULT_PRESENTATION)).toBe(12.5);
  const p = { ...DEFAULT_PRESENTATION, numberFormat: 'commaPoint' } as const;
  for (const text of [
    '12,5',
    '1,23,4',
    '1234,567',
    '1,234.5,6',
    '1 234',
    '1e3',
    '--1',
    '1.',
    'Infinity',
    '9'.repeat(310),
  ]) {
    expect(() => parseNumber(text, p)).toThrow('1,234.5');
  }
  expect(() =>
    parseNumber('12.5', { ...DEFAULT_PRESENTATION, numberFormat: 'pointComma' }),
  ).toThrow('1.234,5');
});

it('E04-S07 preserves exact decimal digits and refuses quantities outside numeric(18,6)', () => {
  expect(parseDecimal('-9 007 199 254 740 993,100', DEFAULT_PRESENTATION)).toBe(
    '-9007199254740993.100',
  );
  expect(parseQuantity('999 999 999 999,999999', DEFAULT_PRESENTATION)).toBe('999999999999.999999');
  for (const text of ['1000000000000', '0000000000001', '0,0000001', '1 23', '1,2.3']) {
    expect(() => parseQuantity(text, DEFAULT_PRESENTATION)).toThrow(RangeError);
  }
});
