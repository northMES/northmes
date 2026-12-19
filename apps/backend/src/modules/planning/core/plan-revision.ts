// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { Transaction } from 'kysely';
import type { PlanningDatabase } from '../infrastructure/database.ts';

/** Serialize planning changes at one plant until the caller commits or rolls back. */
export async function advancePlanRevision(tx: Transaction<PlanningDatabase>, plant: string) {
  await tx
    .insertInto('planning.plant_plan_state')
    .values({ scope_id: plant, revision: '1' })
    .onConflict((c) =>
      c
        .column('scope_id')
        .doUpdateSet((eb) => ({ revision: eb('planning.plant_plan_state.revision', '+', '1') })),
    )
    .execute();
}
