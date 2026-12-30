// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { lockCalendarPlant, publishChange } from './calendar-version.ts';
import type { CoreContext } from './context.ts';

export async function deviationCalendar(
  { tx, plantId }: CoreContext,
  equipmentIds: string[],
  action: 'create' | 'delete',
) {
  if (!plantId) throw new NotFoundException();
  if (equipmentIds.length) {
    const machines = await tx
      .selectFrom('core.equipment')
      .select(['id', 'archived_at'])
      .where('scope_id', '=', plantId)
      .where('id', 'in', equipmentIds)
      .orderBy('id')
      .forUpdate()
      .execute();
    if (
      machines.length !== equipmentIds.length ||
      (action === 'create' && machines.some((machine) => machine.archived_at))
    )
      throw new NotFoundException('Machine not found.');
  }
  // The plant lock serializes changes to the bounded list, including whole-plant exceptions.
  await lockCalendarPlant(tx, plantId);
  const calendar = await tx
    .selectFrom('core.calendar')
    .select('id')
    .where('scope_id', '=', plantId)
    .where('is_default', '=', true)
    .executeTakeFirst();
  if (!calendar) throw new NotFoundException('Set up the plant calendar first.');
  return { plantId, calendarId: calendar.id };
}

export function publishDeviation(
  context: CoreContext,
  plantId: string,
  calendarId: string,
  { equipmentIds }: { equipmentIds: string[] },
) {
  // Version 1 has no minute bounds. Invalidate all dates at the affected scope.
  return publishChange(context, plantId, calendarId, {
    fromLocal: null,
    ...(equipmentIds.length ? { all: false, equipmentIds } : { all: true }),
  });
}
