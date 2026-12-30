// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { CalendarShift } from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { forbidden, requestScope } from './access/request-scope.ts';
import { deviationLimit, deviationsAt, machineDeviations } from './calendar-deviations.ts';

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
  deviations: Awaited<ReturnType<typeof machineDeviations>>;
}

/** Read the complete pattern in one statement so an edit cannot split the snapshot. */
export async function readCalendars(
  tx: Transaction<CoreDatabase>,
  versionId?: string,
  machine?: { scope_id: string; calendar_id: string | null },
  workload?: { plantId: string; calendarIds: string[]; onLimit: () => never },
) {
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
  if (workload) {
    query = query
      .where('c.scope_id', '=', workload.plantId)
      .where('c.id', 'in', workload.calendarIds)
      .limit(10001);
  }
  if (machine) {
    query = query.where('c.scope_id', '=', machine.scope_id);
    query = machine.calendar_id
      ? query.where('c.id', '=', machine.calendar_id)
      : query.where('c.is_default', '=', true);
  }
  const calendars = new Map<string, CalendarRecord>();
  const versions = new Map<string, CalendarVersionRecord>();
  const shifts = new Map<string, CalendarShift>();
  const rows = await query.execute();
  if (workload && rows.length > 10000) workload.onLimit();
  for (const row of rows) {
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

/** A deadline uses the plant clock even if no machine has a calendar yet. */
export async function deadlineClock<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  needShifts: boolean,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const plant = await tx
    .selectFrom('core.plant')
    .select(['time_zone', sql<Date>`core.clock_now()`.as('asOf')])
    .where('id', '=', plantId)
    .executeTakeFirstOrThrow();
  const calendar = needShifts
    ? (await readCalendars(tx, undefined, { scope_id: plantId, calendar_id: null }))[0]
    : undefined;
  return { timeZone: plant.time_zone, asOf: plant.asOf, calendar };
}

/** A machine without its own pattern inherits its plant's default calendar. */
export async function calendarForPlanning<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  equipmentId: string,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const machine = await tx
    .selectFrom('core.equipment')
    .select([
      'scope_id',
      'company_id',
      'calendar_id',
      'code',
      sql<Date>`core.clock_now()`.as('now'),
    ])
    .where('id', '=', equipmentId)
    .where('scope_id', '=', plantId)
    .where('archived_at', 'is', null)
    .where('is_plannable', '=', true)
    .executeTakeFirst();
  if (!machine) return;
  const [calendar] = await readCalendars(tx, undefined, machine);
  if (calendar) {
    calendar.deviations = await machineDeviations(tx, plantId, equipmentId, machine.code);
  }
  return { calendar, code: machine.code, companyId: machine.company_id, now: machine.now };
}

/** The unique default calendar confirms working hours without loading any shift patterns. */
export async function workloadClock<DB>(transaction: Transaction<DB>, plantId: string) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const clock = await tx
    .selectFrom('core.calendar as c')
    .innerJoin('core.plant as p', 'p.id', 'c.scope_id')
    .where('c.scope_id', '=', plantId)
    .where('c.is_default', '=', true)
    .select(['c.id', 'p.time_zone', 'p.production_day_start'])
    .executeTakeFirst();
  if (!clock?.time_zone || !clock.production_day_start) return null;
  return {
    defaultCalendarId: clock.id,
    timeZone: clock.time_zone,
    productionDayStart: clock.production_day_start.slice(0, 5),
  };
}

/** Only patterns used by selected machines count toward the workload limit. */
export async function workloadCalendars<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  ids: readonly string[] | null | undefined,
  onLimit: () => never,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  let query = tx
    .selectFrom('core.equipment')
    .where('scope_id', '=', plantId)
    .where('archived_at', 'is', null)
    .where('is_plannable', '=', true)
    .select(['id', 'code', 'calendar_id as calendarId']);
  if (ids) query = query.where('id', 'in', ids);
  const rows = await query.limit(501).execute();
  if (rows.length > 500) onLimit();
  if (!rows.length) return { machines: [], calendars: [], clock: null };
  const clock = await workloadClock(tx, plantId);
  if (!clock) throw new BadRequestException('Confirm plant working hours.');
  const machines = rows.map((row) => ({
    ...row,
    calendarId: row.calendarId ?? clock.defaultCalendarId,
  }));
  const calendarIds = [...new Set(machines.map((m) => m.calendarId))];
  const calendars = await readCalendars(tx, undefined, undefined, {
    plantId,
    calendarIds,
    onLimit,
  });
  return { machines, calendars, clock };
}

/** ADR 0025 rule 8. The caller includes the parts of jobs outside the report. */
export async function workloadDeviations<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  timeZone: string,
  fromMs: number,
  toMs: number,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  return (
    await deviationsAt(tx, plantId)
      .where(
        'd.starts_local',
        '<',
        sql<string>`(${new Date(toMs).toISOString()}::timestamptz at time zone ${timeZone}) + interval '1 day'`,
      )
      .where(
        'd.ends_local',
        '>',
        sql<string>`(${new Date(fromMs).toISOString()}::timestamptz at time zone ${timeZone}) - interval '1 day'`,
      )
      .limit(deviationLimit + 1)
      .execute()
  )
    .filter((row) => row.all || row.equipmentIds.length > 0)
    .map(({ kind, startsLocal, endsLocal, all, equipmentIds }) => ({
      kind,
      startsLocal,
      endsLocal,
      ...(!all && { equipment: equipmentIds }),
    }));
}

@Injectable()
export class CalendarService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<CoreDatabase>) {}

  timeZones() {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read time zones.');
    return this.db.transaction(async (tx) => {
      const { rows } = await sql<{
        name: string;
      }>`select distinct name from pg_timezone_names`.execute(tx);
      const instant = Temporal.Instant.fromEpochMilliseconds(0);
      const zones: string[] = [];
      for (const { name } of rows) {
        try {
          instant.toZonedDateTimeISO(name);
          zones.push(name);
        } catch (error) {
          // PostgreSQL can include aliases that the runtime does not recognise.
          if (!(error instanceof RangeError)) throw error;
        }
      }
      return zones.sort();
    });
  }

  deviations(first?: number | null) {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read deviations.');
    const size = z
      .number()
      .int()
      .min(1)
      .max(deviationLimit)
      .safeParse(first ?? deviationLimit);
    if (!size.success) throw new BadRequestException('Invalid deviation count.');
    return this.db.transaction(async (tx) => {
      const rows = await deviationsAt(tx, plantId)
        // A hidden machine link must not make a full page look like the end of the list.
        .where(({ eb, or, exists, selectFrom }) =>
          or([
            eb('d.applies_to_all', '=', true),
            exists(
              selectFrom('core.calendar_deviation_equipment as link')
                .select('link.id')
                .whereRef('link.scope_id', '=', 'd.scope_id')
                .whereRef('link.deviation_id', '=', 'd.id'),
            ),
          ]),
        )
        .orderBy('d.starts_local')
        .orderBy('d.id')
        .limit(size.data)
        .execute();
      return rows.filter((row) => row.all || row.equipmentIds.length > 0);
    });
  }

  list(): Promise<CalendarRecord[]> {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read calendars.');
    return this.db.transaction((tx) => readCalendars(tx));
  }
}
