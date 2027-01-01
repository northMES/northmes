// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { planRevised } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import type { Transaction } from 'kysely';
import type { PlanningDatabase } from '../infrastructure/database.ts';

/** Take the plant lock before any order lock, including the parent foreign key check. */
export async function lockPlan(tx: Transaction<PlanningDatabase>, plantId: string) {
  await tx
    // biome-ignore lint/plugin/no-writes-outside-commands: planning commands need a row to lock in their transaction even before the first revision.
    .insertInto('planning.plant_plan_state')
    .values({ scope_id: plantId })
    .onConflict((c) => c.column('scope_id').doNothing())
    .execute();
  await tx
    .selectFrom('planning.plant_plan_state')
    .select('revision')
    .where('scope_id', '=', plantId)
    .forUpdate()
    .executeTakeFirstOrThrow();
}

/** Serialize planning changes at one plant until the caller commits or rolls back. */
export async function advancePlanRevision(
  tx: Transaction<PlanningDatabase>,
  plant: string,
  publish?: HandlerContext['publish'],
  ids: string[] | null = null,
) {
  const { revision } = await tx
    // biome-ignore lint/plugin/no-writes-outside-commands: planning handlers advance the revision in the same transaction as their changes.
    .insertInto('planning.plant_plan_state')
    .values({ scope_id: plant, revision: '1' })
    .onConflict((c) =>
      c
        .column('scope_id')
        .doUpdateSet((eb) => ({ revision: eb('planning.plant_plan_state.revision', '+', '1') })),
    )
    .returning('revision')
    .executeTakeFirstOrThrow();
  if (publish)
    await publish(
      planRevised,
      { id: plant, version: Number(revision), scopeId: plant },
      { changedJobOrderIds: ids && ids.length <= 200 ? ids : null },
    );
  return revision;
}
