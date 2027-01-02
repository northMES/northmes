// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { timestamp } from '@northmes/contracts';
import type { CalendarShift } from '@northmes/core-contracts';
import { expandCalendar } from '@northmes/planning-domain';
import { DATABASE } from '@northmes/sdk/data';
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import type { SnapshotDatabase } from '../../../db/scoped-database.ts';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { forbidden, readIn, requestScope } from './access/request-scope.ts';
import { deviationLimit, deviationsAt, machineDeviations } from './calendar-deviations.ts';
import { invalidInput } from './invalid-input.ts';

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

const maxBoardPatternRows = 10_000;

/** Read the complete pattern in one statement so an edit cannot split the snapshot. */
export async function readCalendars(
  tx: Transaction<CoreDatabase>,
  versionId?: string,
  machine?:
    | { scope_id: string; calendar_id: string | null }
    | { scope_id: string; calendarIds: string[]; firstDate: string; lastDate: string },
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
    ]);
  if (versionId) query = query.where('v.id', '=', versionId);
  if (workload) {
    query = query
      .where('c.scope_id', '=', workload.plantId)
      .where('c.id', 'in', workload.calendarIds)
      .limit(10001);
  }
  if (machine) {
    query = query.where('c.scope_id', '=', machine.scope_id);
    if ('calendarIds' in machine) {
      // Include the version in force on the preceding night and each change after it.
      query = query
        .where('c.id', 'in', machine.calendarIds)
        .where('v.effective_from', '<=', machine.lastDate)
        .where(sql<boolean>`not exists (
          select 1 from core.calendar_version newer
          where newer.calendar_id = v.calendar_id and newer.effective_from > v.effective_from
            and newer.effective_from <= ${machine.firstDate}::date
        )`);
    } else
      query = machine.calendar_id
        ? query.where('c.id', '=', machine.calendar_id)
        : query.where('c.is_default', '=', true);
  }
  // Expansion selects versions by date and normalizes intervals. Only the editor
  // needs row order. Avoid sorting the full join before the board limit can stop it.
  const board = machine && 'calendarIds' in machine;
  const rows = await (board
    ? query.limit(maxBoardPatternRows + 1)
    : query
        .orderBy('c.is_default', 'desc')
        .orderBy('c.name')
        .orderBy('v.effective_from')
        .orderBy('s.week_index')
        .orderBy('s.position')
        .orderBy('b.position')
  ).execute();
  if (board && rows.length > maxBoardPatternRows)
    throw invalidInput(
      'core.calendar_pattern_limit',
      'Too many shifts and breaks. Zoom in or choose fewer machines.',
    );
  if (workload && rows.length > 10000) workload.onLimit();
  const calendars = new Map<string, CalendarRecord>();
  const versions = new Map<string, CalendarVersionRecord>();
  const shifts = new Map<string, CalendarShift>();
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
  if (!board) {
    for (const version of versions.values()) version.weeksJson = JSON.stringify(version.weeks);
  }
  return [...calendars.values()];
}

/** The plant clock for calendar dates, independent of production day boundaries. */
export function planningTimeZone() {
  const { plantId } = requestScope('core.calendar:read');
  return sql<string>`(select time_zone from core.plant where id=${plantId})`;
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
  if (!clock)
    throw invalidInput('core.plant_working_hours_required', 'Confirm plant working hours.');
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

/** Compare wall times so the day can contain 23 or 25 elapsed hours. */
export function productionDayOf(
  instant: Temporal.Instant,
  clock: Pick<CalendarRecord, 'timeZone' | 'productionDayStart'>,
) {
  const local = instant.toZonedDateTimeISO(clock.timeZone);
  const date = local.toPlainDate();
  return (
    Temporal.PlainTime.compare(local.toPlainTime(), clock.productionDayStart) < 0
      ? date.subtract({ days: 1 })
      : date
  ).toString();
}

// Supply zero seconds for minute precision before validating the offset.
const instant = z
  .string()
  .max(29)
  .refine((text) => !/\.\d{4}/.test(text))
  .transform((text) => text.replace(/(T\d\d:\d\d)(Z|[+-]\d\d:\d\d)$/, '$1:00$2'))
  .pipe(timestamp);
const visibleRange = z.object({
  equipmentIds: z.array(z.uuid()).min(1).max(100),
  from: instant,
  to: instant,
});

async function boardAvailability(
  tx: Transaction<CoreDatabase>,
  plantId: string,
  { equipmentIds, from, to }: z.output<typeof visibleRange>,
) {
  const ids = equipmentIds.map((id) => id.toLowerCase());
  const duration = to.getTime() - from.getTime();
  const distinct = new Set(ids).size === ids.length;
  if (
    !distinct ||
    duration <= 0 ||
    duration > 93 * 86_400_000 ||
    from.getUTCFullYear() < 2 ||
    to.getUTCFullYear() > 9998
  )
    throw invalidInput(
      'core.invalid_availability_range',
      'Choose distinct machines and a positive range of at most 93 days.',
      ...(distinct ? ['from', 'to'] : ['equipmentIds']),
    );

  const machines = await tx
    .selectFrom('core.equipment as e')
    .innerJoin('core.plant as p', 'p.id', 'e.scope_id')
    .innerJoin('core.calendar as c', (join) =>
      join.onRef('c.scope_id', '=', 'e.scope_id').on('c.is_default', '=', true),
    )
    .select([
      'e.id',
      'p.time_zone',
      'p.calendar_revision',
      sql<string>`coalesce(e.calendar_id, c.id)`.as('calendarId'),
    ])
    .where('e.scope_id', '=', plantId)
    .where('e.id', 'in', ids)
    .where('e.archived_at', 'is', null)
    .where((row) => row.or([row('e.is_plannable', '=', true), row('e.is_oee', '=', true)]))
    .execute();
  const plant = machines[0];
  if (!plant || machines.length !== ids.length) throw new NotFoundException('Machine not found.');
  const timeZone = plant.time_zone;
  if (!timeZone) throw new NotFoundException('Set up the plant calendar first.');
  const start = Temporal.Instant.fromEpochMilliseconds(from.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime()
    .subtract({ days: 1 });
  const end = Temporal.Instant.fromEpochMilliseconds(to.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime();
  const calendarIds = new Set(machines.map((machine) => machine.calendarId));
  const calendars = await readCalendars(tx, undefined, {
    scope_id: plantId,
    calendarIds: [...calendarIds],
    firstDate: start.toPlainDate().toString(),
    lastDate: end.toPlainDate().toString(),
  });
  const versions = new Map(calendars.map((c) => [c.id, c.versions]));
  const overrides = new Map(machines.map((m) => [m.id, versions.get(m.calendarId) ?? []]));
  const rows = await deviationsAt(tx, plantId)
    .where('d.starts_local', '<', end.add({ days: 1 }).toString())
    .where('d.ends_local', '>', start.toString())
    .execute();
  const deviations: CalendarRecord['deviations'] = [];
  for (const { all, equipmentIds, startsLocal, endsLocal, kind } of rows) {
    const equipment = equipmentIds.filter((id) => overrides.has(id));
    if (all || equipment.length)
      deviations.push({ startsLocal, endsLocal, kind, ...(all ? {} : { equipment }) });
  }
  const windowsFor = expandCalendar(
    { timeZone, deviations, versions: [] },
    from.getTime(),
    to.getTime(),
    overrides,
  );
  let count = 0;
  return {
    revision: plant.calendar_revision,
    machines: ids.map((equipmentId) => {
      const windows = windowsFor(equipmentId);
      count += windows.length;
      if (count > 50_000)
        throw invalidInput('core.availability_window_limit', 'Zoom in or choose fewer machines.');
      return {
        equipmentId,
        windows: windows.map(({ fromMs, toMs }) => ({
          from: new Date(fromMs),
          to: new Date(toMs),
        })),
      };
    }),
  };
}

@Injectable()
export class CalendarService {
  constructor(@Inject(DATABASE) private readonly db: SnapshotDatabase<CoreDatabase>) {}

  availability(input: z.input<typeof visibleRange>) {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read availability.');
    requestScope('core.equipment:read');
    const parsed = visibleRange.safeParse(input);
    if (!parsed.success)
      throw invalidInput(
        'core.invalid_availability_input',
        'Choose 1 to 100 machines and instants with offsets.',
        ...new Set(
          parsed.error.issues.flatMap(({ path }) => (typeof path[0] === 'string' ? [path[0]] : [])),
        ),
      );
    return this.db.transaction(
      (tx) => boardAvailability(tx, plantId, parsed.data),
      'repeatable read',
    );
  }

  productionDayOf(instant: Temporal.Instant) {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read the production day.');
    return this.db.transaction(async (tx) => {
      const plant = await tx
        .selectFrom('core.plant')
        .select(['time_zone as timeZone', 'production_day_start as productionDayStart'])
        .where('id', '=', plantId)
        .executeTakeFirst();
      if (!plant?.timeZone || !plant.productionDayStart)
        throw new NotFoundException('Set up the plant calendar first.');
      return productionDayOf(instant, {
        timeZone: plant.timeZone,
        productionDayStart: plant.productionDayStart,
      });
    });
  }

  clock() {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read its clock.');
    return this.db.transaction(async (tx) => {
      const row = await tx
        .selectFrom('core.plant')
        .select(['time_zone', 'production_day_start'])
        .where('id', '=', plantId)
        .executeTakeFirstOrThrow();
      return row.time_zone && row.production_day_start
        ? { timeZone: row.time_zone, productionDayStart: row.production_day_start.slice(0, 5) }
        : null;
    });
  }

  timeZones() {
    const { plantId } = requestScope('core.calendar:read');
    if (!plantId) throw forbidden('Choose a plant to read time zones.');
    return this.supportedZones();
  }

  plantTimeZones(companyId: string) {
    const scope = requestScope('core.plant:create', companyId);
    if (scope.plantId || scope.principal.scopes.get(companyId)?.parentId !== null)
      throw forbidden('Choose a company to create a plant.');
    return readIn(scope, () => this.supportedZones());
  }

  private supportedZones() {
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
    if (!size.success)
      throw invalidInput('core.invalid_deviation_count', 'Invalid deviation count.', 'first');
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
