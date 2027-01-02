// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { timestamp } from '@northmes/contracts';
import { calendarChanged, operationToolChanged, toolChanged } from '@northmes/core-contracts';
import { lockChanged, lockRenewed, planRevised } from '@northmes/planning-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import { z } from 'zod';
import { can, requestScope } from '../../core/public-api.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { invalidInput } from './input-error.ts';

interface EventLog extends PlanningDatabase {
  'core.event': {
    id: string;
    scope_id: string;
    event: string;
    entity_id: string;
    schema_version: number;
    position: string | null;
    data: unknown;
  };
}

const cursor = z.union([z.literal('start'), z.uuid()]).nullish();
// Keep the original calendar date for validation and never round a range boundary.
const instant = z
  .string()
  .max(29)
  .refine((text) => !/\.\d{4}/.test(text))
  .transform((text) => text.replace(/(T\d\d:\d\d)(Z|[+-]\d\d:\d\d)$/, '$1:00$2'))
  .pipe(timestamp);
const range = z
  .object({ from: instant, to: instant })
  .refine(({ from, to }) => from < to && from.getUTCFullYear() >= 1 && to.getUTCFullYear() <= 9999);

@Injectable()
export class BoardChangesService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<EventLog>) {}

  /** Page by published position, but expose only an in-scope event id, never a global count. */
  read(after?: string | null, from?: string | null, to?: string | null) {
    const { plantId, companyId, principal } = requestScope('planning.productionOrder:read');
    if (!plantId || !cursor.safeParse(after).success)
      throw invalidInput(
        'planning.board.invalid_cursor',
        'Choose a plant and a valid board cursor.',
        plantId ? 'after' : undefined,
      );
    const bounds = from == null && to == null ? undefined : range.safeParse({ from, to });
    if (bounds && !bounds.success)
      throw invalidInput('planning.board.invalid_range', 'Choose a valid board range.');
    const contracts = [
      planRevised,
      lockChanged,
      lockRenewed,
      calendarChanged,
      operationToolChanged,
      toolChanged,
    ];
    return this.db.transaction(async (tx) => {
      const published = tx
        .selectFrom('core.event')
        .where((eb) =>
          eb.or([
            eb('scope_id', '=', plantId),
            eb.and([eb('scope_id', '=', companyId), eb('event', '=', toolChanged.name)]),
          ]),
        )
        .where((eb) =>
          eb.or(
            contracts.map((contract) =>
              eb.and([
                eb('event', '=', contract.name),
                eb('schema_version', '=', contract.version),
              ]),
            ),
          ),
        )
        .where('position', 'is not', null);
      // Earlier cursors still mark a position after read access changes.
      let events = published;
      if (!can(principal, 'core.calendar:read', plantId))
        events = events.where('event', '!=', calendarChanged.name);
      if (
        !['core.routing:read', 'core.article:read', 'core.tool:read'].every((permission) =>
          can(principal, permission, plantId),
        )
      )
        events = events.where('event', 'not in', [operationToolChanged.name, toolChanged.name]);
      if (!after) {
        const latest = await events.select('id').orderBy('position', 'desc').executeTakeFirst();
        return { cursor: latest?.id ?? 'start', changedJobOrderIds: [] };
      }
      const position =
        after === 'start'
          ? '0'
          : (await published.select('position').where('id', '=', after).executeTakeFirst())
              ?.position;
      if (!position)
        throw new DomainError({
          status: HttpStatus.BAD_REQUEST,
          code: 'planning.board.unknown_cursor',
          message: 'Unknown board cursor.',
        });
      const rows = await events
        .select(['id', 'data', 'event', 'entity_id'])
        .where('position', '>', position)
        .orderBy('position')
        .limit(100)
        .execute();
      const next = rows.at(-1)?.id ?? after;
      const jobs = new Set<string>();
      const orders = new Set<string>();
      for (const row of rows) {
        if (
          row.event === calendarChanged.name ||
          row.event === operationToolChanged.name ||
          row.event === toolChanged.name
        )
          return { cursor: next, changedJobOrderIds: null };
        if (row.event === lockChanged.name || row.event === lockRenewed.name) {
          orders.add(row.entity_id);
          continue;
        }
        const { changedJobOrderIds } = planRevised.data.parse(row.data);
        if (!changedJobOrderIds) return { cursor: next, changedJobOrderIds: null };
        for (const id of changedJobOrderIds) jobs.add(id);
        if (jobs.size > 200) return { cursor: next, changedJobOrderIds: null };
      }
      if (orders.size) {
        const reserved = await tx
          .selectFrom('planning.job_order_detail')
          .select('id')
          .where('scope_id', '=', plantId)
          .where('production_order_id', 'in', [...orders])
          .limit(201)
          .execute();
        for (const row of reserved) jobs.add(row.id);
        if (jobs.size > 200) return { cursor: next, changedJobOrderIds: null };
      }
      const page = { cursor: next, changedJobOrderIds: [...jobs] };
      if (!bounds || !jobs.size) return page;
      const { from, to } = bounds.data;
      // Compare in Postgres at the same precision as planningBoard. Missing,
      // cancelled or unplaced jobs cannot establish that the page is unrelated.
      const outside = await tx
        .selectFrom('planning.job_order_detail')
        .select('production_order_id')
        .where('scope_id', '=', plantId)
        .where('id', 'in', page.changedJobOrderIds)
        .where('status', '!=', 'cancelled')
        .where('equipment_id', 'is not', null)
        .where('setup_start_at', 'is not', null)
        .where('end_at', 'is not', null)
        .where((eb) =>
          eb.or([
            eb('end_at', '<=', sql<Date>`${from.toISOString()}::timestamptz`),
            eb('setup_start_at', '>=', sql<Date>`${to.toISOString()}::timestamptz`),
          ]),
        )
        .limit(200)
        .execute();
      if (outside.length !== jobs.size) return page;
      return {
        ...page,
        outsideProductionOrderIds: [...new Set(outside.map((row) => row.production_order_id))],
      };
    });
  }
}
