// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable } from '@nestjs/common';
import type { CalendarShift } from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { sql, type Transaction } from 'kysely';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { forbidden, requestScope } from './access/request-scope.ts';

type Week = CalendarShift[];
export type CalendarVersionRecord = {
  id: string;
  version: number;
  calendarId: string;
  effectiveFrom: string;
  cycleAnchor: string;
  frozen: boolean;
  weeksJson: string;
} & ({ weekRule: 'anchored'; weeks: Week[] } | { weekRule: 'isoParity'; weeks: [Week, Week] });

export interface CalendarRecord {
  id: string;
  name: string;
  isDefault: boolean;
  timeZone: string;
  productionDayStart: string;
  revision: number;
  versions: CalendarVersionRecord[];
  deviations: [];
}

/** Read the complete pattern in one statement so an edit cannot split the snapshot. */
export async function readCalendars(tx: Transaction<CoreDatabase>, versionId?: string) {
  let query = tx
    .selectFrom('core.calendar as c')
    .innerJoin('core.plant as p', 'p.id', 'c.scope_id')
    .innerJoin('core.calendar_version as v', 'v.calendar_id', 'c.id')
    .innerJoin('core.calendar_shift as s', 's.version_id', 'v.id')
    .leftJoin('core.calendar_break as b', 'b.shift_id', 's.id')
    .select([
      'c.id',
      'c.name',
      'c.is_default',
      'p.time_zone',
      'p.production_day_start',
      'p.calendar_revision',
      'v.id as versionId',
      'v.version',
      'v.cycle_weeks',
      'v.week_rule',
      sql<string>`to_char(v.effective_from, 'YYYY-MM-DD')`.as('effectiveFrom'),
      sql<string>`to_char(v.cycle_anchor, 'YYYY-MM-DD')`.as('cycleAnchor'),
      sql<boolean>`core.calendar_frozen(c.scope_id, v.effective_from)`.as('frozen'),
      's.id as shiftId',
      's.week_index',
      's.iso_weekday',
      's.label',
      's.start_time',
      's.end_time',
      'b.start_time as breakStart',
      'b.end_time as breakEnd',
    ])
    .orderBy('c.is_default', 'desc')
    .orderBy('c.name')
    .orderBy('v.effective_from')
    .orderBy('s.week_index')
    .orderBy('s.position')
    .orderBy('b.position');
  if (versionId) query = query.where('v.id', '=', versionId);
  const calendars = new Map<string, CalendarRecord>();
  const versions = new Map<string, CalendarVersionRecord>();
  const shifts = new Map<string, CalendarShift>();
  for (const row of await query.execute()) {
    let calendar = calendars.get(row.id);
    if (!calendar) {
      if (!row.time_zone || !row.production_day_start) throw new Error('Missing plant clock');
      calendar = {
        id: row.id,
        name: row.name,
        isDefault: row.is_default,
        revision: row.calendar_revision,
        timeZone: row.time_zone,
        productionDayStart: row.production_day_start.slice(0, 5),
        versions: [],
        deviations: [],
      };
      calendars.set(row.id, calendar);
    }
    let version = versions.get(row.versionId);
    if (!version) {
      const base = {
        id: row.versionId,
        version: row.version,
        calendarId: row.id,
        effectiveFrom: row.effectiveFrom,
        cycleAnchor: row.cycleAnchor,
        frozen: row.frozen,
        weeksJson: '',
      };
      version =
        row.week_rule === 'isoParity'
          ? { ...base, weekRule: 'isoParity', weeks: [[], []] }
          : {
              ...base,
              weekRule: 'anchored',
              weeks: Array.from({ length: row.cycle_weeks }, () => []),
            };
      versions.set(row.versionId, version);
      calendar.versions.push(version);
    }
    let shift = shifts.get(row.shiftId);
    if (!shift) {
      shift = {
        isoWeekday: row.iso_weekday,
        start: row.start_time.slice(0, 5),
        end: row.end_time.slice(0, 5),
        ...(row.label === null ? {} : { label: row.label }),
        breaks: [],
      };
      shifts.set(row.shiftId, shift);
      version.weeks[row.week_index]?.push(shift);
    }
    if (row.breakStart && row.breakEnd)
      shift.breaks.push({ start: row.breakStart.slice(0, 5), end: row.breakEnd.slice(0, 5) });
  }
  for (const version of versions.values()) version.weeksJson = JSON.stringify(version.weeks);
  return [...calendars.values()];
}

@Injectable()
export class CalendarService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<CoreDatabase>) {}

  list(): Promise<CalendarRecord[]> {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read calendars.');
    return this.db.transaction((tx) => readCalendars(tx));
  }
}
