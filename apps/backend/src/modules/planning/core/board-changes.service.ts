// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { planRevised } from '@northmes/planning-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { z } from 'zod';
import { requestScope } from '../../core/public-api.ts';

interface EventLog {
  'core.event': {
    id: string;
    scope_id: string;
    event: string;
    schema_version: number;
    position: string | null;
    data: unknown;
  };
}

const cursor = z.union([z.literal('start'), z.uuid()]).nullish();

@Injectable()
export class BoardChangesService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<EventLog>) {}

  /** Page by published position, but expose only a plant-local event id, never a global count. */
  read(after?: string | null) {
    const { plantId } = requestScope('planning.productionOrder:read');
    if (!plantId || !cursor.safeParse(after).success)
      throw new BadRequestException('Choose a plant and a valid board cursor.');
    return this.db.transaction(async (tx) => {
      const events = tx
        .selectFrom('core.event')
        .where('scope_id', '=', plantId)
        .where('event', '=', planRevised.name)
        .where('schema_version', '=', planRevised.version)
        .where('position', 'is not', null);
      if (!after) {
        const latest = await events.select('id').orderBy('position', 'desc').executeTakeFirst();
        return { cursor: latest?.id ?? 'start', changedJobOrderIds: [] };
      }
      const position =
        after === 'start'
          ? '0'
          : (await events.select('position').where('id', '=', after).executeTakeFirst())?.position;
      if (!position) throw new BadRequestException('Unknown board cursor.');
      const rows = await events
        .select(['id', 'data'])
        .where('position', '>', position)
        .orderBy('position')
        .limit(100)
        .execute();
      const next = rows.at(-1)?.id ?? after;
      const jobs = new Set<string>();
      for (const row of rows) {
        const { changedJobOrderIds } = planRevised.data.parse(row.data);
        if (!changedJobOrderIds) return { cursor: next, changedJobOrderIds: null };
        for (const id of changedJobOrderIds) jobs.add(id);
        if (jobs.size > 200) return { cursor: next, changedJobOrderIds: null };
      }
      return { cursor: next, changedJobOrderIds: [...jobs] };
    });
  }
}
