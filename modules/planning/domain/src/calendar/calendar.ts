// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// A working-time calendar as the domain reads it (ADR 0025): a weekly pattern of shifts with their
// breaks on the plant's wall clock, and deviations that open or close time plant-wide or on named
// machines. availabilityOf expands it to the half-open millisecond windows of one machine over a
// range, with Temporal at the edges only.
import type {} from 'temporal-polyfill/types/global';
import {
  clipWindows,
  subtractWindows,
  unionWindows,
  type Window,
  type Windows,
} from './windows.ts';

/** A span on the wall clock, "06:00" to "15:00"; an end at or before the start is on the next date. */
export interface ClockSpan {
  readonly start: string;
  readonly end: string;
}

/** One shift of the weekly pattern on an ISO weekday (1 Monday to 7 Sunday), with its breaks. */
export interface Shift extends ClockSpan {
  readonly isoWeekday: number;
  readonly breaks: readonly ClockSpan[];
}

/**
 * A deviation from the pattern (ADR 0025): overtime opens time, non-working closes it, between two
 * wall-clock instants of the plant. Without `equipment` it applies to the whole plant.
 */
export interface CalendarDeviation {
  readonly kind: 'overtime' | 'nonWorking';
  /** A plant-local date and time, "2026-11-09T00:00". */
  readonly startsLocal: string;
  readonly endsLocal: string;
  readonly reason?: string;
  /** The machines it applies to, by code; none, or an empty list, means the whole plant. */
  readonly equipment?: readonly string[];
}

/** A plant-local start date and a repeating pattern anchored to a Monday (ADR 0025). */
export type CalendarVersion = {
  readonly effectiveFrom: string;
  readonly cycleAnchor: string;
} & (
  | { readonly weekRule?: 'anchored'; readonly weeks: readonly (readonly Shift[])[] }
  | {
      readonly weekRule: 'isoParity';
      readonly weeks: readonly [odd: readonly Shift[], even: readonly Shift[]];
    }
);

interface CalendarBase {
  /** The plant's IANA zone. */
  readonly timeZone: string;
  readonly deviations: readonly CalendarDeviation[];
}

export type WorkingCalendar = CalendarBase &
  ({ readonly shifts: readonly Shift[] } | { readonly versions: readonly CalendarVersion[] });

/** Select by start date, even when a shift or its breaks continue into a new version. */
export function shiftsOn(calendar: WorkingCalendar, date: Temporal.PlainDate): readonly Shift[] {
  if ('shifts' in calendar) return calendar.shifts.filter((s) => s.isoWeekday === date.dayOfWeek);
  const day = date.toString();
  let active: CalendarVersion | undefined;
  for (const version of calendar.versions) {
    if (version.effectiveFrom <= day && (!active || version.effectiveFrom > active.effectiveFrom)) {
      active = version;
    }
  }
  if (!active) return [];
  const index = cycleWeek(active, date);
  return active.weeks[index]?.filter((s) => s.isoWeekday === date.dayOfWeek) ?? [];
}

function cycleWeek(version: CalendarVersion, date: Temporal.PlainDate): number {
  if (version.weekRule === 'isoParity') return (date.weekOfYear ?? 0) % 2 === 1 ? 0 : 1;
  const length = version.weeks.length;
  if (length <= 1) return 0;
  // Count local weeks, not elapsed hours. Floor also assigns the Sunday before the anchor to week -1.
  const days = Temporal.PlainDate.from(version.cycleAnchor).until(date).days;
  return ((Math.floor(days / 7) % length) + length) % length;
}

/** The shape a one-shift weekly calendar is written in, such as the A1 calendar of the fixtures. */
export interface WeeklyCalendarInput {
  readonly timeZone: string;
  /** The ISO weekdays with the shift. */
  readonly weekdays: readonly number[];
  readonly shift: ClockSpan;
  readonly breaks: readonly ClockSpan[];
  readonly deviations?: readonly CalendarDeviation[];
}

/** A calendar with one shift on each of its weekdays. */
export function weeklyCalendar(
  input: WeeklyCalendarInput,
): CalendarBase & { readonly shifts: readonly Shift[] } {
  return {
    timeZone: input.timeZone,
    shifts: input.weekdays.map((isoWeekday) => ({
      isoWeekday,
      start: input.shift.start,
      end: input.shift.end,
      breaks: input.breaks,
    })),
    deviations: input.deviations ?? [],
  };
}

/**
 * A wall-clock time of the plant as an instant, with the clamp rule of ADR 0024: a time in the
 * spring gap is the first instant after the gap, a repeated autumn time is its first occurrence.
 * The rule is monotonic, so adjacent windows stay adjacent.
 */
export function resolveWallClock(
  timeZone: string,
  date: Temporal.PlainDate,
  time: Temporal.PlainTime,
): number {
  const local = date.toPlainDateTime(time);
  const first = local.toZonedDateTime(timeZone, { disambiguation: 'earlier' });
  if (first.toPlainDateTime().equals(local)) return first.epochMilliseconds;
  const transition = first.getTimeZoneTransition('next');
  return transition === null ? first.epochMilliseconds : transition.epochMilliseconds;
}

/** A plant-local "2026-11-09T00:00" as an instant through the clamp rule. */
export function resolveLocalDateTime(timeZone: string, local: string): number {
  return localInstant((date, time) => resolveWallClock(timeZone, date, time), local);
}

/** ADR 0027: only date-only orders take their deadline time from the plan snapshot. */
export function deadlineMs(
  order: { readonly deadlineDate: string; readonly deadlineTime?: string | null | undefined },
  settings: {
    readonly deadlineRule: 'startOfDay' | 'endOfShift';
    readonly shiftEndForDeadline: string;
  },
  timeZone: string,
): number {
  const time =
    order.deadlineTime ??
    (settings.deadlineRule === 'startOfDay' ? '00:00' : settings.shiftEndForDeadline);
  return resolveLocalDateTime(timeZone, `${order.deadlineDate}T${time}`);
}

function clockOf(clock: string): Temporal.PlainTime {
  return Temporal.PlainTime.from(clock);
}

type Resolve = (date: Temporal.PlainDate, time: Temporal.PlainTime) => number;

function localInstant(resolve: Resolve, local: string): number {
  const plain = Temporal.PlainDateTime.from(local);
  return resolve(plain.toPlainDate(), plain.toPlainTime());
}

/** Cache the instant of local midnight only when the next 24 hours have one offset.
 * A missing midnight (even a skipped date) fails the round trip. An overlap at
 * midnight starts at its first occurrence, so the rollback is still ahead. */
function calendarClock(timeZone: string): Resolve {
  const midnight = clockOf('00:00');
  const starts = new Map<string, number | null>();
  return (date, time) => {
    const key = date.toString();
    let start = starts.get(key);
    if (start === undefined) {
      const local = date.toPlainDateTime(midnight);
      const first = local.toZonedDateTime(timeZone, { disambiguation: 'earlier' });
      const next = first.getTimeZoneTransition('next');
      start =
        first.toPlainDateTime().equals(local) &&
        (!next || next.epochMilliseconds >= first.epochMilliseconds + 86_400_000)
          ? first.epochMilliseconds
          : null;
      starts.set(key, start);
    }
    if (start === null) return resolveWallClock(timeZone, date, time);
    return start + ((time.hour * 60 + time.minute) * 60 + time.second) * 1000 + time.millisecond;
  };
}

/**
 * A clock span of a shift as a window on a date: the end lies on the next date when it is at or
 * before the start, as a night shift's does.
 */
function spanOn(resolve: Resolve, date: Temporal.PlainDate, span: ClockSpan): Window {
  const start = clockOf(span.start);
  const end = clockOf(span.end);
  const endDate = Temporal.PlainTime.compare(end, start) <= 0 ? date.add({ days: 1 }) : date;
  return {
    fromMs: resolve(date, start),
    toMs: resolve(endDate, end),
  };
}

/** A break of a shift as a window: a break that starts before the shift lies on the next date. */
function breakOn(
  resolve: Resolve,
  date: Temporal.PlainDate,
  shift: Shift,
  pause: ClockSpan,
): Window {
  const shiftStart = clockOf(shift.start);
  const start = clockOf(pause.start);
  const end = clockOf(pause.end);
  const startDate =
    Temporal.PlainTime.compare(start, shiftStart) < 0 ? date.add({ days: 1 }) : date;
  const endDate =
    Temporal.PlainTime.compare(end, start) <= 0 ? startDate.add({ days: 1 }) : startDate;
  return {
    fromMs: resolve(startDate, start),
    toMs: resolve(endDate, end),
  };
}

function deviationWindow(resolve: Resolve, deviation: CalendarDeviation): Window {
  return {
    fromMs: localInstant(resolve, deviation.startsLocal),
    toMs: localInstant(resolve, deviation.endsLocal),
  };
}

/**
 * The availability of one machine, or of the plant when no machine is named, inside [fromMs, toMs)
 * as sorted, disjoint windows (ADR 0025 rules 7 to 9): the shifts less their breaks on every date
 * from the local date of `from` less one day to the local date of `to`, plus plant-wide overtime,
 * less plant-wide non-working time, plus the machine's overtime, less its non-working time, then
 * clipped to the range. An equipment deviation therefore overrides a plant-wide one, and within one
 * scope non-working wins over overtime.
 */
export function availabilityOf(
  calendar: WorkingCalendar,
  equipment: string | undefined,
  fromMs: number,
  toMs: number,
): Window[] {
  return [...expandCalendar(calendar, fromMs, toMs)(equipment)];
}

/** Create one reader per snapshot and horizon. Reuse the same versions array for machines
 * on the same calendar. They share its windows unless a machine deviation applies. */
export function expandCalendar(
  calendar: WorkingCalendar,
  fromMs: number,
  toMs: number,
  machineVersions?: ReadonlyMap<string, readonly CalendarVersion[]>,
): (equipment?: string) => Windows {
  if (toMs <= fromMs) return () => [];
  const resolve = calendarClock(calendar.timeZone);
  const plant: CalendarDeviation[] = [];
  const machines = new Map<string, CalendarDeviation[]>();
  for (const deviation of calendar.deviations) {
    if (!deviation.equipment?.length) {
      plant.push(deviation);
      continue;
    }
    for (const code of deviation.equipment) {
      const list = machines.get(code) ?? [];
      list.push(deviation);
      machines.set(code, list);
    }
  }
  const resolved = new Map<CalendarDeviation, Window>();
  function apply(base: Windows, deviations: CalendarDeviation[]): Windows {
    const overtime: Window[] = [];
    const closed: Window[] = [];
    for (const deviation of deviations) {
      const span = resolved.get(deviation) ?? deviationWindow(resolve, deviation);
      resolved.set(deviation, span);
      (deviation.kind === 'overtime' ? overtime : closed).push(span);
    }
    return clipWindows(subtractWindows(unionWindows(base, overtime), closed), fromMs, toMs);
  }
  // The snapshot holds one versions array per calendar, shared by its machines.
  const bases = new Map<readonly CalendarVersion[] | undefined, Windows>();
  const adjusted = new Map<string, Windows>();
  return (equipment) => {
    const override = equipment === undefined ? undefined : machineVersions?.get(equipment);
    const versions = override ?? ('versions' in calendar ? calendar.versions : undefined);
    let base = bases.get(versions);
    if (!base) {
      const pattern = override
        ? { timeZone: calendar.timeZone, versions: override, deviations: plant }
        : calendar;
      base = apply(shiftWindows(pattern, fromMs, toMs, resolve), plant);
      bases.set(versions, base);
    }
    if (equipment === undefined) return base;
    const deviations = machines.get(equipment);
    if (!deviations) return base;
    const windows = adjusted.get(equipment) ?? apply(base, deviations);
    adjusted.set(equipment, windows);
    return windows;
  };
}

function shiftWindows(
  calendar: WorkingCalendar,
  fromMs: number,
  toMs: number,
  resolve: Resolve,
): Windows {
  const { timeZone } = calendar;
  const firstDate = Temporal.Instant.fromEpochMilliseconds(fromMs)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .subtract({ days: 1 });
  const lastDate = Temporal.Instant.fromEpochMilliseconds(toMs)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
  const open: Window[] = [];
  const closed: Window[] = [];
  for (
    let date = firstDate;
    Temporal.PlainDate.compare(date, lastDate) <= 0;
    date = date.add({ days: 1 })
  ) {
    for (const shift of shiftsOn(calendar, date)) {
      open.push(spanOn(resolve, date, shift));
      for (const pause of shift.breaks) closed.push(breakOn(resolve, date, shift, pause));
    }
  }
  return subtractWindows(open, closed);
}
