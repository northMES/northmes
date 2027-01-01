// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { StockUnitCode } from '@northmes/contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { readIn, stockArticles } from '../../core/public-api.ts';
import {
  type CountArgs,
  countList,
  type StockArgs,
  stockList,
} from '../api/stock/queries/stock.list.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { countColumns, stockScope } from './stock-scope.ts';

type StockDatabase = PlanningDatabase & {
  items: { id: string; code: string; name: string; stock_unit: StockUnitCode };
  latest: {
    quantity: string | null;
    unit: StockUnitCode | null;
    version: number | null;
    counted_at: Date | null;
  };
};

function eligible(warehouseId: string, articleId?: string) {
  const scope = stockScope();
  if (
    !z.uuid().safeParse(warehouseId).success ||
    (articleId !== undefined && !z.uuid().safeParse(articleId).success)
  )
    throw new BadRequestException('Choose valid warehouse and article IDs.');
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
}
