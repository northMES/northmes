// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  availabilityOf,
  resolveLocalDateTime,
  subtractWindows,
  weeklyCalendar,
} from '@northmes/planning-domain';
import type { GanttCalendar } from '../gantt-data.ts';
import type { ClosedWindow, TimeRange, TimeScale } from './time-scale.ts';

export interface ShadedWindow extends ClosedWindow {
  readonly closures?: readonly (TimeRange & { reason: string })[];
}

/** Navigation and drawing both skip windows narrower than one pixel (ADR 0089). */
export function visibleShading(window: ShadedWindow, scale: TimeScale) {
  const fromMs = Math.max(window.fromMs, scale.range.fromMs);
  const toMs = Math.min(window.toMs, scale.range.toMs);
  if (fromMs >= toMs) return undefined;
  const left = scale.x(fromMs);
  const right = scale.x(toMs);
  return right - left < 1 ? undefined : { fromMs, toMs, left, right };
}

/** Placements and the timeline use the same shift expansion and deviation precedence (ADR 0025). */
export function workingCalendarOf(calendar: GanttCalendar, timeZone: string) {
  return weeklyCalendar({ ...calendar, timeZone });
}

export function openWindows(
  calendar: GanttCalendar,
  timeZone: string,
  range: TimeRange,
  equipment?: string,
) {
  return availabilityOf(workingCalendarOf(calendar, timeZone), equipment, range.fromMs, range.toMs);
}

export function closedWindows(
  calendar: GanttCalendar,
  timeZone: string,
  range: TimeRange,
  equipment?: string,
) {
  return subtractWindows([range], openWindows(calendar, timeZone, range, equipment));
}

/** A gap is shared by every row. Only machine overtime can open time the plant closes.
 * Ask the domain for those machines' windows so a closure within overtime still wins. */
export function axisGaps(calendar: GanttCalendar, timeZone: string, range: TimeRange) {
  const plant = closedWindows(calendar, timeZone, range);
  const codes = new Set(
    calendar.deviations?.flatMap((d) => (d.kind === 'overtime' ? (d.equipment ?? []) : [])),
  );
  if (!codes.size) return plant;
  return subtractWindows(
    plant,
    [...codes].flatMap((code) => openWindows(calendar, timeZone, range, code)),
  );
}

/** Keep a reason on its own part of a closed window, not the adjoining night or break.
 * Intersecting with actual closed time excludes any machine overtime on a plant holiday. */
function shadedWindows(
  calendar: GanttCalendar,
  timeZone: string,
  range: TimeRange,
  equipment?: string,
): ShadedWindow[] {
  const closed = closedWindows(calendar, timeZone, range, equipment);
  const reasons = (calendar.deviations ?? []).flatMap((d) => {
    if (d.kind !== 'nonWorking' || !d.reason) return [];
    if (d.equipment?.length && (equipment === undefined || !d.equipment.includes(equipment)))
      return [];
    return [
      {
        fromMs: resolveLocalDateTime(timeZone, d.startsLocal),
        toMs: resolveLocalDateTime(timeZone, d.endsLocal),
        reason: d.reason,
      },
    ];
  });
  if (!reasons.length) return closed;
  return closed.map((window) => {
    const closures = reasons.flatMap((d) => {
      const fromMs = Math.max(window.fromMs, d.fromMs);
      const toMs = Math.min(window.toMs, d.toMs);
      return fromMs < toMs ? [{ fromMs, toMs, reason: d.reason }] : [];
    });
    return closures.length ? { ...window, closures } : window;
  });
}

/** Machines without their own deviations share the summary rows' windows. */
export function rowShading(calendar: GanttCalendar, timeZone: string, range: TimeRange) {
  const plant = shadedWindows(calendar, timeZone, range);
  const codes = new Set(calendar.deviations?.flatMap((d) => d.equipment ?? []));
  const machines = new Map(
    [...codes].map((code) => [code, shadedWindows(calendar, timeZone, range, code)]),
  );
  return (code?: string) => (code === undefined ? plant : (machines.get(code) ?? plant));
}

export function workingMsBetween(
  calendar: GanttCalendar,
  timeZone: string,
  fromMs: number,
  toMs: number,
  equipment?: string,
) {
  return openWindows(calendar, timeZone, { fromMs, toMs }, equipment).reduce(
    (sum, window) => sum + (window.toMs - window.fromMs),
    0,
  );
}
