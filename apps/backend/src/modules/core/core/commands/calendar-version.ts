// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import {
  calendarChanged,
  calendarWeeks,
  type createCalendarVersion,
} from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { readCalendars } from '../calendar.service.ts';
import { invalidInput } from '../invalid-input.ts';
import type { CoreContext } from './context.ts';

export type VersionInput = z.output<typeof createCalendarVersion.input>;
type Write = Pick<CoreContext, 'tx' | 'publish'>;

/** Calendar writers lock affected machines by id, then the plant, then calendar rows. */
export function lockCalendarPlant(tx: Write['tx'], plantId: string) {
  return tx
    .selectFrom('core.plant')
    .select(['time_zone', 'production_day_start', 'name'])
    .where('id', '=', plantId)
    .forUpdate()
    .executeTakeFirstOrThrow();
}

export function refuse(code: string, message: string): never {
  throw new DomainError({ code, message, status: HttpStatus.PRECONDITION_FAILED });
}

/** Check each transition, including a change at midnight that crosses a date boundary. */
export async function validateClock(tx: Write['tx'], timeZone: string, productionDayStart: string) {
  const result = await sql<{ now: string }>`select core.clock_now()::text as now
    from pg_timezone_names where name = ${timeZone}`.execute(tx);
  const now = result.rows[0]?.now;
  if (!now) throw invalidInput('core.invalid_time_zone', 'Choose an IANA time zone.', 'timeZone');
  try {
    const start = Temporal.Instant.from(now).toZonedDateTimeISO(timeZone);
    const until = start.add({ years: 10 });
    const time = Temporal.PlainTime.from(productionDayStart);
    let change = start.getTimeZoneTransition('next');
    while (change && Temporal.ZonedDateTime.compare(change, until) <= 0) {
      for (const date of [
        change.subtract({ nanoseconds: 1 }).toPlainDate(),
        change.toPlainDate(),
      ]) {
        date.toPlainDateTime(time).toZonedDateTime(timeZone, { disambiguation: 'reject' });
      }
      change = change.getTimeZoneTransition('next');
    }
  } catch {
    throw invalidInput(
      'core.invalid_production_day_start',
      'Choose a valid zone and a day start that occurs once on each date.',
      'timeZone',
      'productionDayStart',
    );
  }
}

export async function setClock(tx: Write['tx'], plantId: string, input: VersionInput) {
  const { timeZone, productionDayStart } = input;
  if (!timeZone || !productionDayStart)
    throw invalidInput(
      'core.plant_clock_required',
      'Enter the plant time zone and production day start.',
      !timeZone && 'timeZone',
      !productionDayStart && 'productionDayStart',
    );
  await validateClock(tx, timeZone, productionDayStart);
  await tx
    .updateTable('core.plant')
    .set({ time_zone: timeZone, production_day_start: productionDayStart })
    .where('id', '=', plantId)
    .execute();
}

function parseWeeks(text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidInput('core.invalid_weeks_json', 'Enter a JSON array of weeks.', 'weeksJson');
  }
  const parsed = calendarWeeks.safeParse(value);
  if (!parsed.success)
    throw invalidInput(
      'core.invalid_shift_pattern',
      'Enter at least one shift, with valid clock times and breaks inside the shift.',
      'weeksJson',
    );
  return parsed.data;
}

export async function writeVersion(
  { tx, publish }: Write,
  input: VersionInput,
  plantId: string,
  calendarId: string,
  previous?: string,
) {
  const { id, effectiveFrom } = input;
  const weeks = parseWeeks(input.weeksJson);
  const rule = input.weekRule === 'isoParity' ? 'isoParity' : 'anchored';
  if (rule === 'isoParity' && weeks.length !== 2)
    throw invalidInput(
      'core.calendar_parity_weeks_required',
      'Enter odd and even weeks.',
      'weeksJson',
    );
  if (
    previous !== effectiveFrom &&
    !input.confirmed &&
    Temporal.PlainDate.from(effectiveFrom).dayOfWeek !== 1
  ) {
    refuse(
      'core.calendar_confirmation_required',
      'This version starts on a day other than Monday. Confirm its start date.',
    );
  }
  const clash = await tx
    .selectFrom('core.calendar_version')
    .select('id')
    .where('calendar_id', '=', calendarId)
    .where('effective_from', '=', effectiveFrom)
    .where('id', '!=', id)
    .executeTakeFirst();
  if (clash)
    refuse('core.calendar_date_taken', 'This calendar already has a version on that date.');
  if (!previous) {
    const active = await tx
      .selectFrom('core.calendar_version')
      .select('id')
      .where('calendar_id', '=', calendarId)
      .where(sql<boolean>`core.calendar_frozen(scope_id, effective_from)`)
      .where(sql<boolean>`core.calendar_frozen(scope_id, ${effectiveFrom}::date)`)
      .executeTakeFirst();
    if (active) refuse('core.calendar_frozen', 'A correction must start on a future date.');
  }
  const values = {
    effective_from: effectiveFrom,
    cycle_weeks: weeks.length,
    week_rule: rule,
  } as const;
  if (previous) {
    await tx.updateTable('core.calendar_version').set(values).where('id', '=', id).execute();
    await tx.deleteFrom('core.calendar_break').where('version_id', '=', id).execute();
    await tx.deleteFrom('core.calendar_shift').where('version_id', '=', id).execute();
  } else {
    await tx
      .insertInto('core.calendar_version')
      .values({ ...values, id, scope_id: plantId, calendar_id: calendarId })
      .execute();
  }
  const common = { scope_id: plantId, version_id: id };
  const shifts = weeks.flatMap((week, week_index) =>
    week.map((shift, position) => ({
      ...common,
      id: randomUUID(),
      week_index,
      position,
      iso_weekday: shift.isoWeekday,
      label: shift.label ?? null,
      start_time: shift.start,
      end_time: shift.end,
      breaks: shift.breaks,
    })),
  );
  await tx
    .insertInto('core.calendar_shift')
    .values(shifts.map(({ breaks: _, ...row }) => row))
    .execute();
  const breaks = shifts.flatMap((shift) =>
    shift.breaks.map((b, position) => ({
      ...common,
      shift_id: shift.id,
      position,
      start_time: b.start,
      end_time: b.end,
    })),
  );
  if (breaks.length) await tx.insertInto('core.calendar_break').values(breaks).execute();
  await publishChange({ tx, publish }, plantId, calendarId, {
    all: true,
    fromLocal: previous && previous < effectiveFrom ? previous : effectiveFrom,
  });
  const version = (await readCalendars(tx, id))[0]?.versions[0];
  if (!version) throw new Error('Missing calendar version');
  return version;
}

export async function publishChange(
  { tx, publish }: Write,
  plantId: string,
  calendarId: string,
  range:
    | { all: true; fromLocal: string | null }
    | { all: false; equipmentIds: string[]; fromLocal: null },
) {
  const { calendar_revision } = await tx
    .updateTable('core.plant')
    .set((eb) => ({ calendar_revision: eb('calendar_revision', '+', 1) }))
    .where('id', '=', plantId)
    .returning('calendar_revision')
    .executeTakeFirstOrThrow();
  await publish(
    calendarChanged,
    { id: calendarId, version: calendar_revision, scopeId: plantId },
    {
      plantId,
      ...range,
      toLocal: null,
    },
  );
}
