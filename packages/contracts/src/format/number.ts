// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type StockUnitCode, type Unit, unitOf } from '../units.ts';
import { type Presentation, pinnedLocale } from './presentation.ts';

const signs = {
  spaceComma: { group: '\u00a0', decimal: ',' },
  commaPoint: { group: ',', decimal: '.' },
  pointComma: { group: '.', decimal: ',' },
};

const formatters = new Map<number, Intl.NumberFormat>();

function formatter(decimals: number): Intl.NumberFormat {
  const cached = formatters.get(decimals);
  if (cached) return cached;
  const created = new Intl.NumberFormat(pinnedLocale, {
    maximumFractionDigits: decimals,
    useGrouping: 'always',
  });
  formatters.set(decimals, created);
  return created;
}

export function formatNumber(
  value: number | string,
  p: Presentation,
  { decimals = 6 } = {},
): string {
  // Check the range without rounding the decimal text passed to the formatter.
  if (
    typeof value === 'string'
      ? !/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))
      : !Number.isFinite(value)
  ) {
    throw new RangeError('Expected a finite decimal.');
  }
  const { group, decimal } = signs[p.numberFormat];
  return formatter(decimals)
    .formatToParts(value as number | `${number}`)
    .map((part) => {
      if (part.type === 'group') return group;
      if (part.type === 'decimal') return decimal;
      if (part.type === 'minusSign') return '-';
      return part.value;
    })
    .join('');
}

/** Stock quantities retain all six places of numeric(18,6), even for units with fewer display decimals. */
export function formatQuantity(value: string, stockUnit: StockUnitCode, p: Presentation): string {
  return `${formatNumber(value, p, { decimals: 6 })} ${unitOf(stockUnit).symbol}`;
}

export function formatMeasure(value: number | string, unit: Unit, p: Presentation): string {
  return `${formatNumber(value, p, unit)} ${unit.symbol}`;
}

export function measureAccessibleName(value: number | string, unit: Unit, p: Presentation): string {
  return `${formatNumber(value, p, unit)} ${unit.name}`;
}

const input = {
  spaceComma: /^-?(?:\d+|\d{1,3}(?:[ \u00a0]\d{3})+)(?:[,.]\d+)?$/,
  commaPoint: /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/,
  pointComma: /^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/,
};

function invalidNumber(p: Presentation): RangeError {
  return new RangeError(`Enter a number like ${formatNumber(1234.5, p)}.`);
}

/** Returns a point-decimal string without grouping. Keeps fractional digits, including zeros. */
export function parseDecimal(text: string, p: Presentation): string {
  if (!input[p.numberFormat].test(text)) throw invalidNumber(p);
  const { group, decimal } = signs[p.numberFormat];
  return text.replaceAll(' ', '').replaceAll(group, '').replace(decimal, '.');
}

export function parseQuantity(text: string, p: Presentation): string {
  const value = parseDecimal(text, p);
  if (!/^-?\d{1,12}(?:\.\d{1,6})?$/.test(value)) {
    throw new RangeError('Enter up to 12 integer digits and 6 decimal places.');
  }
  return value;
}

/** For measured values. Use parseDecimal or parseQuantity when the wire value is a string. */
export function parseNumber(text: string, p: Presentation): number {
  const value = Number(parseDecimal(text, p));
  if (!Number.isFinite(value)) throw invalidNumber(p);
  return value;
}
