// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createPersonalDashboardTab } from '@northmes/core-contracts';
import { registerCommand } from '@northmes/sdk/commands';
import { sql } from 'kysely';
import { currentPrincipal } from '../../../../principal.ts';
import { companyOf, forbidden } from '../access/request-scope.ts';
import type { CoreContext } from './context.ts';
import type { DashboardTabRow } from './save-dashboard-tab.handler.ts';

export const CreatePersonalDashboardTabCommand = registerCommand(createPersonalDashboardTab, {
  async handle(_input, { tx, plantId }: CoreContext): Promise<DashboardTabRow> {
    const principal = currentPrincipal();
    if (!plantId || !principal?.userId || principal.type === 'integration') {
      throw forbidden('A personal dashboard requires a signed-in user at a plant.');
    }
    const companyId = companyOf(principal, plantId);
    const owner = principal.userId;
    // Two plants can request the same user's first tab at once. Serialize only that pair.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`core.personal-dashboard:${companyId}:${owner}`},0))`.execute(
      tx,
    );
    const existing = await tx
      .selectFrom('core.dashboard_tab')
      .selectAll()
      .where('company_id', '=', companyId)
      .where('owner_id', '=', owner)
      .orderBy('position')
      .orderBy('id')
      .executeTakeFirst();
    if (existing) return existing;
    return tx
      .insertInto('core.dashboard_tab')
      .values({
        scope_id: companyId,
        company_id: companyId,
        owner_id: owner,
        name: 'My dashboard',
        position: 0,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  },
});
