// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';
import { commaList, type Scope } from './comma-list.ts';
import type { PlantSettingsPreview } from './plant-settings-data.ts';

/**
 * The machines list stores the search in q, Plannable only in plannable=1 and Show archived
 * in archived=1. Group and Calendar use comma lists of group codes and calendar ids. The token
 * `none` selects machines without a calendar. Older links can use a unique calendar name.
 * Defaults stay out of the URL and each invalid key falls back independently (ADR 0062).
 */
export interface MachineListSearch {
  readonly q?: string;
  readonly group?: readonly string[];
  readonly calendar?: readonly string[];
  readonly plannable?: 1;
  readonly archived?: 1;
}

/**
 * The URL keys of the equipment groups list (design #729, EG1): the Scope filter as a comma list
 * of company and plant, and Show archived as archived=1 (ADR 0062).
 */
export interface EquipmentGroupListSearch {
  readonly scope?: readonly Scope[];
  readonly archived?: 1;
}

/** The URL keys of the plant page: the page state the mock source answers with (PP4 to PP7). */
export interface PlantPageSearch {
  readonly preview?: PlantSettingsPreview;
}

/** The URL keys of a calendar's page: the first plant date of the week its week view shows. */
export interface CalendarPageSearch {
  readonly view?: 'hours';
  readonly source?: 'plant';
  readonly week?: string;
  /** The page state the mock source answers with, as on the plant page. */
  readonly preview?: PlantSettingsPreview;
}

/** A filter key's comma list of codes, or a validated view's list, each value once. */
function codeList() {
  return z
    .unknown()
    .transform((raw): string[] | undefined => {
      // The router parses each value as JSON, so an all-digit code such as group=100 arrives as a
      // number: it is one value, as a string is.
      const values =
        typeof raw === 'string'
          ? raw.split(',')
          : Array.isArray(raw)
            ? raw
            : typeof raw === 'number' || typeof raw === 'boolean'
              ? [raw]
              : [];
      const picked = [...new Set(values.map(String))].filter(
        (each) => each.length > 0 && each.length <= 64,
      );
      return picked.length === 0 ? undefined : picked;
    })
    .catch(undefined);
}

/** The page states of the calendars pages; noCalendar is the plant page's alone. */
const preview = z.enum(['loading', 'empty', 'error', 'forbidden']).optional().catch(undefined);

/** The page states of the plant page (design #767, PP4 to PP7). */
const plantPreview = z
  .enum(['loading', 'error', 'forbidden', 'noCalendar', 'example'])
  .optional()
  .catch(undefined);

/** A checkbox kept in the URL as 1, such as Plannable only or Show archived. */
const flag = z
  .union([z.literal(1), z.literal('1'), z.literal(true)])
  .transform(() => 1 as const)
  .optional()
  .catch(undefined);

const machineListKeys = z.object({
  q: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().trim().min(1).max(100))
    .optional()
    .catch(undefined),
  group: codeList(),
  calendar: codeList(),
  plannable: flag,
  archived: flag,
});

/** The keys of a parsed view without the undefined ones, so an absent key stays out of the URL. */
function defined<View extends object>(view: View): View {
  return Object.fromEntries(
    Object.entries(view).filter(([, value]) => value !== undefined),
  ) as View;
}

export function machineListSearch(raw: Record<string, unknown>): MachineListSearch {
  return defined(machineListKeys.parse(raw));
}

/** A list view as the URL holds it: each filter's picked values as a comma list. */
export function urlSearchOf(
  view: MachineListSearch | EquipmentGroupListSearch,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(view).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join(',') : value,
    ]),
  );
}

const equipmentGroupListKeys = z.object({
  scope: commaList(['company', 'plant'] as const),
  archived: flag,
});

export function equipmentGroupListSearch(raw: Record<string, unknown>): EquipmentGroupListSearch {
  return defined(equipmentGroupListKeys.parse(raw));
}

/**
 * The URL keys of the plant page (design #767): the page state the mock source answers with,
 * noCalendar among them, the plant before its first calendar version.
 */
export function plantPageSearch(raw: Record<string, unknown>): PlantPageSearch {
  const parsed = plantPreview.parse(raw.preview);
  return parsed === undefined ? {} : { preview: parsed };
}

/** The URL keys of the calendars list and a calendar's page: the week and the preview. */
export function calendarPageSearch(raw: Record<string, unknown>): CalendarPageSearch {
  const week = z.iso.date().optional().catch(undefined).parse(raw.week);
  const previewed = preview.parse(raw.preview);
  return {
    ...(raw.source === 'plant' && { source: 'plant' as const }),
    ...(raw.source === 'plant' && raw.view === 'hours' && { view: 'hours' as const }),
    ...(week !== undefined && { week }),
    ...(previewed !== undefined && { preview: previewed }),
  };
}
