// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { requestScope } from './access/request-scope.ts';
import { requireArticleAssigned, searchablePlantArticles } from './article.service.ts';

/** Recheck the warehouse and the article in the same statement as the stock read. */
export function stockArticles(warehouseId: string) {
  const { plantId, companyId } = requestScope('core.warehouse:read');
  const articles = searchablePlantArticles();
  if (!plantId || !articles) throw new Error('Stock requires a plant and article access.');
  return sql`(select a.* from ${articles} a where exists (
    select 1 from core.warehouse w where w.id=${warehouseId} and w.plant_id=${plantId}
      and w.company_id=${companyId} and w.archived_at is null
  ))`;
}

async function lockReference(tx: Transaction<CoreDatabase>, articleId: string) {
  await sql`select pg_advisory_xact_lock_shared(hashtextextended(${`core.article:${articleId.toLowerCase()}`}, 0))`.execute(
    tx,
  );
}

/** Counts must not disclose a code or assignment state for an ineligible article. */
export async function lockStockArticle<DB>(transaction: Transaction<DB>, articleId: string) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const articles = searchablePlantArticles();
  if (!articles) throw new NotFoundException('Article not found.');
  const find = async () => {
    const article = await tx
      .selectFrom(articles.as('eligible'))
      .select('stock_unit')
      .where('id', '=', articleId)
      .executeTakeFirst();
    if (!article) throw new NotFoundException('Article not found.');
    return article.stock_unit;
  };
  await find();
  await lockReference(tx, articleId);
  return find();
}

/** Lock only visible, assigned articles. Recheck after any competing writer commits. */
export async function lockArticleForPlanning<DB>(
  transaction: Transaction<DB>,
  plantId: string | undefined,
  articleId: string,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  await requireArticleAssigned(tx, articleId, plantId);
  await lockReference(tx, articleId);
  await requireArticleAssigned(tx, articleId, plantId);
  const article = await tx
    .selectFrom('core.article')
    .select('stock_unit')
    .where('id', '=', articleId)
    .executeTakeFirstOrThrow();
  return article.stock_unit;
}

/** Existing references keep their codes after archive. A remapped warehouse stays hidden. */
export async function materialCodes<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  lines: readonly { articleId: string; sourceWarehouseId: string }[],
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const articles = new Map<string, string>();
  const warehouses = new Map<string, string>();
  if (lines.length) {
    const articleIds = [...new Set(lines.map((line) => line.articleId))];
    const warehouseIds = [...new Set(lines.map((line) => line.sourceWarehouseId))];
    for (const row of await tx
      .selectFrom('core.article')
      .select(['id', 'code'])
      .where('id', 'in', articleIds)
      .execute())
      articles.set(row.id, row.code);
    for (const row of await tx
      .selectFrom('core.warehouse')
      .select(['id', 'code'])
      .where('plant_id', '=', plantId)
      .where('id', 'in', warehouseIds)
      .execute())
      warehouses.set(row.id, row.code);
  }
  return { articles, warehouses };
}
