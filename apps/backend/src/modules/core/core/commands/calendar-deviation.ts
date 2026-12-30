// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { publishChange } from './calendar-version.ts';
import type { CoreContext } from './context.ts';

export async function deviationCalendar({ tx, plantId }: CoreContext) {
  if (!plantId) throw new NotFoundException();
  // Serialize changes to the bounded list at the plant's default calendar.
  const calendar = await tx
    .selectFrom('core.calendar')
    .select('id')
    .where('scope_id', '=', plantId)
    .where('is_default', '=', true)
    .forUpdate()
    .executeTakeFirst();
  if (!calendar) throw new NotFoundException('Set up the plant calendar first.');
  return { plantId, calendarId: calendar.id };
}

export function publishDeviation(
  context: CoreContext,
  plantId: string,
  calendarId: string,
  {
    startsLocal,
    endsLocal,
    equipmentIds,
  }: { startsLocal: string; endsLocal: string; equipmentIds: string[] },
) {
  return publishChange(context, plantId, calendarId, {
    fromLocal: startsLocal,
    toLocal: endsLocal,
    ...(equipmentIds.length ? { all: false, equipmentIds } : { all: true }),
  });
}
