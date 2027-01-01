// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { sql, type Transaction } from 'kysely';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { requireArticleAssigned } from './article.service.ts';

/** Lock only visible, assigned articles. Recheck after any competing writer commits. */
export async function lockArticleForPlanning<DB>(
  transaction: Transaction<DB>,
  plantId: string | undefined,
  articleId: string,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  await requireArticleAssigned(tx, articleId, plantId);
  await sql`select pg_advisory_xact_lock_shared(hashtextextended(${`core.article:${articleId.toLowerCase()}`}, 0))`.execute(
    tx,
  );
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
