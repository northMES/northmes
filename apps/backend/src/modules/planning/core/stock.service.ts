// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { StockUnitCode } from '@northmes/contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { DomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { readIn, requestScope, stockArticles } from '../../core/public-api.ts';
import {
  type CountArgs,
  countList,
  type RequirementArgs,
  requirementList,
  type StockArgs,
  stockList,
} from '../api/stock/queries/stock.list.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { countColumns, stockScope } from './stock-scope.ts';

type StockDatabase = PlanningDatabase & {
  requirements: {
    id: string;
    order_id: string;
    order_number: string;
    operation_id: string;
    operation_number: string;
    sequence: number;
    quantity: string;
    stock_unit: StockUnitCode | null;
    required_at: Date | null;
  };
  items: { id: string; code: string; name: string; stock_unit: StockUnitCode };
  latest: {
    quantity: string | null;
    unit: StockUnitCode | null;
    version: number | null;
    counted_at: Date | null;
  };
};

const stockLookup = z.object({ warehouseId: z.uuid(), articleId: z.uuid().optional() });

function eligible(warehouseId: string, articleId?: string) {
  const scope = stockScope();
  const parsed = stockLookup.safeParse({ warehouseId, articleId });
  if (!parsed.success)
    throw new DomainError({
      status: HttpStatus.BAD_REQUEST,
      code: 'planning.stock.invalid_lookup',
      message: 'Choose valid warehouse and article IDs.',
      fieldErrors: parsed.error.issues.map(({ path, code }) => ({
        path: path.map(String),
        code,
        message: 'Choose a valid ID.',
      })),
    });
  const articles = stockArticles(warehouseId);
  const items = (tx: Transaction<StockDatabase>) =>
    tx
      .selectFrom(sql<StockDatabase['items']>`${articles}`.as('items'))
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('planning.stock_count')
            .select(['quantity', 'stock_unit as unit', 'version', 'counted_at'])
            .where('scope_id', '=', scope.plantId)
            .where('warehouse_id', '=', warehouseId)
            .whereRef('article_id', '=', 'items.id')
            .orderBy('version', 'desc')
            .limit(1)
            .as('latest'),
        (join) => join.onTrue(),
      )
      .select([
        'items.id',
        'items.id as articleId',
        'items.code as articleCode',
        'items.name as articleName',
        'items.stock_unit as stockUnit',
        sql<string>`${warehouseId}::uuid`.as('warehouseId'),
        sql<number>`coalesce(latest.version,0)`.as('version'),
        sql<string | null>`case when latest.unit=items.stock_unit then latest.quantity end`.as(
          'quantity',
        ),
        sql<Date | null>`case when latest.unit=items.stock_unit then latest.counted_at end`.as(
          'countedAt',
        ),
        sql<string | null>`case when latest.unit=items.stock_unit then 'manual' end`.as('source'),
      ]);
  return { scope, items, articles };
}

@Injectable()
export class StockService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<StockDatabase>) {}

  page(warehouseId: string, args: StockArgs) {
    const { scope, items } = eligible(warehouseId);
    return readIn(scope, () => stockList.page(this.db, items, args));
  }
  item(warehouseId: string, articleId: string) {
    const { scope, items } = eligible(warehouseId, articleId);
    return readIn(scope, () =>
      this.db.transaction((tx) => items(tx).where('items.id', '=', articleId).executeTakeFirst()),
    );
  }
  history(warehouseId: string, articleId: string, args: CountArgs) {
    const { scope, articles } = eligible(warehouseId, articleId);
    return readIn(scope, () =>
      countList.page(
        this.db,
        (tx) =>
          tx
            .selectFrom('planning.stock_count')
            .select(countColumns)
            .select(sql<string>`'manual'`.as('source'))
            .where('scope_id', '=', scope.plantId)
            .where('warehouse_id', '=', warehouseId)
            .where('article_id', '=', articleId)
            .where(sql<boolean>`exists(select 1 from ${articles} a where a.id=${articleId})`),
        args,
      ),
    );
  }

  requirements(warehouseId: string, articleId: string, args: RequirementArgs) {
    const { scope, articles } = eligible(warehouseId, articleId);
    requestScope('planning.productionOrder:read');
    // One row per active material. Splits affect timing, never the line quantity.
    // Exclude operations with started jobs because the remaining consumption is unknown.
    const lines = sql<StockDatabase['requirements']>`(
      select m.id,po.id as order_id,po.number as order_number,op.id as operation_id,
        op.display_number as operation_number,op.sequence,m.quantity,m.stock_unit,jobs.required_at
      from planning.production_order_material m
      join planning.production_order_operation op
        on op.scope_id=m.scope_id and op.id=m.production_order_operation_id
      join planning.production_order po on po.scope_id=op.scope_id and po.id=op.production_order_id
      join lateral (
        select case when bool_and(j.setup_start_at is not null) then min(j.setup_start_at) end as required_at
        from planning.job_order j
        where j.scope_id=op.scope_id and j.production_order_operation_id=op.id
        having bool_and(j.status='planned')
      ) jobs on true
      where m.scope_id=${scope.plantId} and m.source_warehouse_id=${warehouseId}
        and m.article_id=${articleId} and m.retired_at is null
        and po.status='released' and op.status in ('registered','planned')
        and exists(select 1 from ${articles} a where a.id=m.article_id)
    )`;
    return readIn(scope, () =>
      requirementList.page(
        this.db,
        (tx) =>
          tx
            .selectFrom(lines.as('requirements'))
            .select([
              'id',
              'order_id as orderId',
              'order_number as orderNumber',
              'operation_id as operationId',
              'operation_number as operationNumber',
              'quantity',
              'stock_unit as stockUnit',
              'required_at as requiredAt',
            ]),
        args,
      ),
    );
  }
}
