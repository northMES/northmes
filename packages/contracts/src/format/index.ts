// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The pure formatters of plant time and durations (ADR 0061, plan 06 "Presentation settings"): the
// web, the server and later reports print the same strings. Every Intl call of the workspace lives
// in this folder; everything else takes a formatted string from here.

import { isoDate, numericDate } from './date.ts';
import { type PlantPresentation, type Presentation, pinnedLocale } from './presentation.ts';

export { dateFormatHint, formatIsoWeek, parsePlantDate } from './date.ts';
export {
  formatMeasure,
  formatNumber,
  formatQuantity,
  measureAccessibleName,
  parseDecimal,
  parseNumber,
  parseQuantity,
} from './number.ts';
export {
  DEFAULT_PRESENTATION,
  dateFormat,
  hourCycle,
  numberFormat,
  type PlantPresentation,
  type Presentation,
  pinnedLocale,
} from './presentation.ts';

type PlantTimeParts = 'date' | 'day' | 'time';

export interface PlantTimeOptions {
  /** With presentation settings, auto labels clocks within an hour of an offset change. */
  readonly zoneName?: 'auto' | 'always' | 'never';
  /**
   * Adds the short zone name, such as CET: a screen asks for it when the browser zone differs from
   * the plant zone (ADR 0061), so a planner elsewhere knows the clock is the plant's.
   */
  readonly zoneLabel?: boolean;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One Intl formatter per zone, parts and zone label, kept because constructing one is slow. */
function formatter(
  timeZone: string,
  parts: PlantTimeParts,
  zoneLabel: boolean,
  hourCycle: Presentation['hourCycle'] = 'h23',
) {
  const key = `${timeZone}|${parts}|${hourCycle}|${zoneLabel ? 'zone' : ''}`;
  const existing = formatters.get(key);
  if (existing !== undefined) return existing;
  const options: Intl.DateTimeFormatOptions = {
    timeZone,
    ...(parts === 'day' && { weekday: 'short', day: 'numeric', month: 'short' }),
    ...(parts === 'date' && { year: 'numeric', day: '2-digit', month: '2-digit' }),
    ...(parts === 'time' && {
      hour: hourCycle === 'h12' ? 'numeric' : '2-digit',
      minute: '2-digit',
      hourCycle,
    }),
    ...(zoneLabel && { timeZoneName: 'short' }),
  };
  const created = new Intl.DateTimeFormat(pinnedLocale, options);
  formatters.set(key, created);
  return created;
}

function partsOf(formatted: Intl.DateTimeFormat, epochMs: number) {
  return Object.fromEntries(
    formatted.formatToParts(epochMs).map(({ type, value }) => [type, value]),
  );
}

function clock(formatted: Intl.DateTimeFormat, epochMs: number): string {
  const { hour, minute, dayPeriod, timeZoneName } = partsOf(formatted, epochMs);
  return [`${hour}:${minute}`, dayPeriod?.toLowerCase(), timeZoneName].filter(Boolean).join(' ');
}

function milliseconds(value: number | string): number {
  return typeof value === 'number' ? value : Temporal.Instant.from(value).epochMilliseconds;
}

/** A numeric date and clock. A zone string keeps the board's short weekday layout. */
export function formatPlantDateTime(
  value: number | string,
  p: string | PlantPresentation,
  options: PlantTimeOptions = {},
): string {
  const epochMs = milliseconds(value);
  return `${formatPlantDate(epochMs, p)} ${formatPlantTime(epochMs, p, options)}`;
}

/** A local ISO date keeps its fields. Only instants need the plant zone. */
export function formatPlantDate(value: number | string, p: string | PlantPresentation): string {
  if (typeof p === 'string') {
    const { weekday, day, month } = partsOf(formatter(p, 'day', false), milliseconds(value));
    return `${weekday} ${day} ${month}`;
  }
  if (typeof value === 'string' && isoDate.test(value)) {
    const [year, month, day] = Temporal.PlainDate.from(value).toString().split('-');
    return numericDate(year, month, day, p);
  }
  const { year, month, day } = partsOf(formatter(p.timeZone, 'date', false), milliseconds(value));
  return numericDate(year, month, day, p);
}

function nearOffsetChange(epochMs: number, zone: string): boolean {
  const local = Temporal.Instant.fromEpochMilliseconds(epochMs).toZonedDateTimeISO(zone);
  return (
    local.subtract({ hours: 1 }).offset !== local.offset ||
    local.add({ hours: 1 }).offset !== local.offset
  );
}

/** An instant or a wall clock. A wall clock alone has no offset or zone label. */
export function formatPlantTime(
  value: number | string,
  p: string | PlantPresentation,
  { zoneLabel, zoneName }: PlantTimeOptions = {},
): string {
  const zone = typeof p === 'string' ? p : p.timeZone;
  const cycle = typeof p === 'string' ? 'h23' : p.hourCycle;
  if (typeof value === 'string' && /^\d\d:/.test(value)) {
    const { hour, minute } = Temporal.PlainTime.from(value);
    return clock(formatter('UTC', 'time', false, cycle), (hour * 60 + minute) * 60000);
  }
  const epochMs = milliseconds(value);
  const mode =
    zoneName ??
    (zoneLabel === undefined && typeof p !== 'string' ? 'auto' : zoneLabel ? 'always' : 'never');
  const label = mode === 'always' || (mode === 'auto' && nearOffsetChange(epochMs, zone));
  return clock(formatter(zone, 'time', label, cycle), epochMs);
}

export function parsePlantTime(text: string, p: Presentation): string {
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)) return text;
  if (p.hourCycle === 'h12') {
    const match = /^(0?[1-9]|1[0-2]):([0-5]\d) (am|pm)$/i.exec(text);
    if (match) {
      const hour = (Number(match[1]) % 12) + (match[3].toLowerCase() === 'pm' ? 12 : 0);
      return `${String(hour).padStart(2, '0')}:${match[2]}`;
    }
    throw new RangeError('Enter a time like 2:05 pm or 14:05.');
  }
  throw new RangeError('Enter a time as HH:mm.');
}

/** A plant date, "2026-11-05", as its weekday, day and month: "Thu 5 Nov". */
export function formatPlantDay(value: string | number, p?: PlantPresentation): string {
  if (typeof value === 'string' && isoDate.test(value)) {
    return formatPlantDate(Date.parse(`${value}T00:00Z`), 'UTC');
  }
  if (!p) return String(value);
  return formatPlantDate(value, p.timeZone);
}

/** Two instants as a span in plant time: "Tue 3 Nov 11:30 to Thu 5 Nov 10:45". */
export function formatSpan(fromMs: number, toMs: number, timeZone: string): string {
  return `${formatPlantDateTime(fromMs, timeZone)} to ${formatPlantDateTime(toMs, timeZone)}`;
}

export interface DurationOptions {
  /**
   * How hours above a day print: `days` as "1 day 4 h 15 min" (the default, for slack, late-by,
   * wait and float), `hours` as "28 h 15 min" (the elapsed and working time of a block, plan 18).
   */
  readonly form?: 'days' | 'hours';
  /** The units as words, "45 minutes", for a sentence such as a link's relation text. */
  readonly style?: 'short' | 'long';
}

/** The unit words of a duration part, short and long, singular and plural. */
const units = {
  day: { short: 'day', long: 'day', longPlural: 'days' },
  hour: { short: 'h', long: 'hour', longPlural: 'hours' },
  minute: { short: 'min', long: 'minute', longPlural: 'minutes' },
  second: { short: 's', long: 'second', longPlural: 'seconds' },
} as const;

/**
 * A number of seconds in words with a unit per part, never a bare number: "15 h 15 min",
 * "1 day 4 h 15 min", "4 h 9 min 40 s", "0 min". A negative duration starts with "minus", as the
 * total float of a row past its latest start does (plan 18).
 */
export function formatDuration(
  seconds: number,
  { form = 'days', style = 'short' }: DurationOptions = {},
): string {
  const whole = Math.round(Math.abs(seconds));
  const part = (count: number, unit: keyof typeof units) => {
    const word =
      style === 'short'
        ? unit === 'day'
          ? count === 1
            ? units.day.short
            : units.day.longPlural
          : units[unit].short
        : count === 1
          ? units[unit].long
          : units[unit].longPlural;
    return `${count} ${word}`;
  };
  if (whole === 0) return part(0, 'minute');
  const parts: string[] = [];
  let rest = whole;
  if (form === 'days' && rest >= 86_400) {
    const days = Math.floor(rest / 86_400);
    parts.push(part(days, 'day'));
    rest -= days * 86_400;
  }
  if (rest >= 3600) {
    parts.push(part(Math.floor(rest / 3600), 'hour'));
    rest %= 3600;
  }
  if (rest >= 60) {
    parts.push(part(Math.floor(rest / 60), 'minute'));
    rest %= 60;
  }
  if (rest > 0) parts.push(part(rest, 'second'));
  return `${seconds < 0 ? 'minus ' : ''}${parts.join(' ')}`;
}
