// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import type { createPlant } from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { currentPrincipal } from '../../../../principal.ts';
import { forbidden } from '../access/request-scope.ts';
import { validateClock } from './calendar-version.ts';
import { requestCompany } from './company-scope.ts';
import type { CoreContext } from './context.ts';

type Input = z.output<typeof createPlant.input>;

function plantIdConflict() {
  return new DomainError({
    code: 'core.plant_id_conflict',
    status: HttpStatus.CONFLICT,
    message: 'A previous request used this plant ID with different details.',
  });
}

export const createPlantHandler = {
  async scope(input: unknown, context: Pick<CoreContext, 'tx' | 'plantId'>) {
    if (context.plantId) return undefined;
    const company = await requestCompany(input, context);
    return company && currentPrincipal()?.scopes.get(company)?.parentId === null
      ? company
      : undefined;
  },
  async handle(input: Input, { tx }: CoreContext) {
    const { id, companyId, slug, name, timeZone, productionDayStart } = input;
    const principal = currentPrincipal();
    if (!principal) throw forbidden('Sign in to create a plant.');
    // Take the next span only after earlier creates in this company have committed.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`core.create-plant:${companyId}`},0))`.execute(
      tx,
    );
    const first = await tx
      .selectFrom('core.plant')
      .select(['id', 'slug', 'name', 'version', 'time_zone', 'production_day_start'])
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst();
    if (first) {
      if (
        first.name !== name ||
        first.slug !== slug ||
        first.time_zone !== timeZone ||
        first.production_day_start !== `${productionDayStart}:00`
      ) {
        throw plantIdConflict();
      }
      return { id, name, slug, version: first.version };
    }
    await validateClock(tx, timeZone, productionDayStart);
    const created = await tx
      .insertInto('core.scope')
      .values({
        id,
        company_id: companyId,
        parent_id: companyId,
        kind: 'plant',
        span: sql<string>`(select int8range(lo,lo+(1::bigint << 32)) from
        (select coalesce(max(upper(span)),1::bigint << 32) as lo from core.scope
         where company_id=${companyId} and kind='plant') next_span)`,
      })
      .onConflict((conflict) => conflict.column('id').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!created) throw plantIdConflict();
    try {
      await tx
        .insertInto('core.plant')
        .values({
          id,
          company_id: companyId,
          name,
          slug,
          time_zone: timeZone,
          production_day_start: productionDayStart,
        })
        .execute();
    } catch (error) {
      const { code, constraint } = error as { code?: unknown; constraint?: unknown };
      if (code !== '23505' || constraint !== 'plant_company_id_slug_key') throw error;
      const message = 'This slug is already in use. Choose another slug.';
      throw new DomainError({
        code: 'core.plant_slug_taken',
        status: HttpStatus.CONFLICT,
        message,
        fieldErrors: [{ path: ['slug'], code: 'core.plant_slug_taken', message }],
      });
    }
    await sql`insert into core.onboarding (scope_id,kind,started_by) values (${id},'plant',${principal.userId})`.execute(
      tx,
    );
    return { id, name, slug, version: 1 };
  },
};
