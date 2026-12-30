// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { updateCalendarVersion } from '@northmes/core-contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import { lockCalendarPlant, refuse, writeVersion } from './calendar-version.ts';
import type { CoreContext } from './context.ts';

async function load(id: string, { tx, plantId }: Pick<CoreContext, 'tx' | 'plantId'>) {
  if (!plantId) return undefined;
  await lockCalendarPlant(tx, plantId);
  return tx
    .selectFrom('core.calendar_version')
    .select([
      'scope_id',
      'calendar_id',
      'version',
      sql<string>`to_char(effective_from, 'YYYY-MM-DD')`.as('previous'),
      sql<boolean>`core.calendar_frozen(scope_id,effective_from)`.as('frozen'),
    ])
    .where('id', '=', id)
    .where('scope_id', '=', plantId)
    .forUpdate()
    .executeTakeFirst();
}

export const updateCalendarVersionHandler = {
  target: {
    entity: 'Calendar version',
    scopeOf: async (id: string, { tx }: Pick<CoreContext, 'tx'>) =>
      (
        await tx
          .selectFrom('core.calendar_version')
          .select('scope_id')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id,
    load,
  },
  async handle(
    input: z.output<typeof updateCalendarVersion.input>,
    context: CoreContext<NonNullable<Awaited<ReturnType<typeof load>>>>,
  ) {
    const { target, tx } = context;
    const plant = await tx
      .selectFrom('core.plant')
      .select(sql<boolean>`core.calendar_frozen(id, ${input.effectiveFrom}::date)`.as('frozen'))
      .where('id', '=', target.scope_id)
      .executeTakeFirstOrThrow();
    if (target.frozen || plant.frozen)
      refuse(
        'core.calendar_frozen',
        'Only future calendar versions can be edited. Create a new version.',
      );
    return writeVersion(context, input, target.scope_id, target.calendar_id, target.previous);
  },
};
