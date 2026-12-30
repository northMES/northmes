// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type {} from 'temporal-polyfill/types/global';
import type { Presentation } from './presentation.ts';

const layouts = {
  iso: 'YYYY-MM-DD',
  dmyDot: 'DD.MM.YYYY',
  dmySlash: 'DD/MM/YYYY',
  mdySlash: 'MM/DD/YYYY',
} as const;

export function dateFormatHint(p: Presentation): string {
  return layouts[p.dateFormat];
}

export const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function parsePlantDate(text: string, p: Presentation): string {
  const hint = dateFormatHint(p);
  const invalid = () => new RangeError(`Enter a valid date as ${hint}.`);
  let date = text;
  if (!isoDate.test(text)) {
    const match = /^(\d{2})([./])(\d{2})\2(\d{4})$/.exec(text);
    if (!match || match[2] !== hint[2]) throw invalid();
    const [, first, , second, year] = match;
    date =
      p.dateFormat === 'mdySlash' ? `${year}-${first}-${second}` : `${year}-${second}-${first}`;
  }
  try {
    return Temporal.PlainDate.from(date).toString();
  } catch {
    throw invalid();
  }
}

export function numericDate(year: string, month: string, day: string, p: Presentation): string {
  return dateFormatHint(p)
    .replace('YYYY', year.padStart(4, '0'))
    .replace('MM', month)
    .replace('DD', day);
}

export function formatIsoWeek(date: string, { withYear = true } = {}): string {
  const { yearOfWeek, weekOfYear } = Temporal.PlainDate.from(date);
  return `${withYear ? `${yearOfWeek}-` : ''}W${String(weekOfYear).padStart(2, '0')}`;
}
