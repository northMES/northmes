// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { StockUnitCode } from '@northmes/contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { sql } from 'kysely';
import { z } from 'zod';
import { readIn, requestScope } from '../../core/public-api.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';

/** Where a production order stands. */
export type ProductionOrderStatus = 'planned' | 'released';

/** A production order as planning's service hands it out. */
export interface ProductionOrderRecord {
  readonly id: string;
  readonly number: string;
  /** The id of core's article the order makes. */
  readonly articleId: string;
  /** The numeric(18,6) quantity as decimal text, such as 12.500000. */
  readonly quantity: string;
  readonly stockUnit: StockUnitCode | null;
  readonly deadlineDate: string | null;
  readonly deadlineTime: string | null;
  readonly status: ProductionOrderStatus;
  readonly routingSnapshotStatus: 'pending' | 'recorded' | 'missing';
  /** Grows by one with every change to the order. */
  readonly version: number;
}

/** The columns of planning.production_order that make a ProductionOrderRecord. */
export const recordColumns = [
  'id',
  'number',
  'article_id as articleId',
  'quantity',
  'stock_unit as stockUnit',
  // Keep the plant's local calendar values out of the server's time zone.
  sql<string | null>`to_char(deadline_date, 'YYYY-MM-DD')`.as('deadlineDate'),
  sql<string | null>`to_char(deadline_time, 'HH24:MI')`.as('deadlineTime'),
  'status',
  'version',
  sql<ProductionOrderRecord['routingSnapshotStatus']>`case
    when status = 'planned' then 'pending'
    when exists (select 1 from planning.production_order_operation op
                  where op.production_order_id = production_order.id) then 'recorded'
    else 'missing' end`.as('routingSnapshotStatus'),
] as const;

/**
 * Reads production orders through the ScopedDatabase, so a caller sees only the orders at the
 * scopes of the principal it runs as, and only when it holds planning.productionOrder:read there.
 */
@Injectable()
export class ProductionOrderService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<PlanningDatabase>) {}

  async byIds(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant || !ids.length) return ids.map(() => null);
    const orders = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .where('scope_id', '=', plant)
          .where('id', 'in', ids)
          .execute(),
      ),
    );
    const byId = new Map(orders.map((order) => [order.id, order]));
    return ids.map((id) => byId.get(id) ?? null);
  }

  async one(id: string): Promise<ProductionOrderRecord | null> {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant || !z.uuid().safeParse(id).success)
      throw new BadRequestException('Choose a plant and a valid production order.');
    const order = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .where('scope_id', '=', plant)
          .where('id', '=', id)
          .executeTakeFirst(),
      ),
    );
    return order ?? null;
  }

  /**
   * The production orders at the request's read scopes, by number. A principal without
   * planning.productionOrder:read where the request runs gets core.forbidden.
   */
  list(): Promise<ProductionOrderRecord[]> {
    const scope = requestScope('planning.productionOrder:read');
    return readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .orderBy('number')
          .orderBy('id')
          .execute(),
      ),
    );
  }
}
