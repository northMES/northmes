// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type SqlBool, sql, type Transaction } from 'kysely';
import type { CoreDatabase } from '../infrastructure/database.ts';

export function assignedArticles(tx: Transaction<CoreDatabase>, plant: string) {
  return tx
    .selectFrom('core.article')
    .where('archived_at', 'is', null)
    .where(sql<SqlBool>`(core.article.all_plants or exists (
      select 1 from core.article_plant ap
      where ap.article_id = core.article.id and ap.plant_id = ${plant}))`);
}

export function assignedOperations(
  tx: Transaction<CoreDatabase>,
  plant: string,
  articleId?: string,
) {
  let articles = assignedArticles(tx, plant).select('id');
  if (articleId) articles = articles.where('id', '=', articleId);
  return tx
    .selectFrom('core.routing_operation')
    .where(
      'routing_id',
      'in',
      tx.selectFrom('core.routing').select('id').where('article_id', 'in', articles),
    );
}

function assignedTools(tx: Transaction<CoreDatabase>, plant: string, articleId?: string) {
  return tx
    .selectFrom('core.operation_tool_detail')
    .where('scope_id', '=', plant)
    .where('routing_operation_id', 'in', assignedOperations(tx, plant, articleId).select('id'))
    .select([
      'routing_operation_id as routingOperationId',
      'tool_id as toolId',
      'pieces_per_cycle as piecesPerCycle',
    ]);
}

export function operationTools(tx: Transaction<CoreDatabase>, plant: string, articleId?: string) {
  return assignedTools(tx, plant, articleId).select([
    'id',
    'version',
    'code',
    'name',
    'archived',
    'article_number as articleNumber',
    'operation_number as operationNumber',
  ]);
}

/** Active choices in tool code order. The limit applies across all requested operations. */
export async function toolsForPlanning<DB>(
  transaction: Transaction<DB>,
  plant: string,
  ids: readonly string[],
  limit?: number,
  toolId?: string,
) {
  if (!ids.length) return [];
  let query = assignedTools(transaction as unknown as Transaction<CoreDatabase>, plant)
    .where('archived', '=', false)
    .where('routing_operation_id', 'in', ids)
    .select(['code', 'name'])
    .orderBy('code')
    .orderBy('routing_operation_id');
  if (toolId !== undefined) {
    query = query.where('tool_id', '=', toolId);
    // Lock only a visible choice. Read it again in a separate statement so a
    // writer that committed while we waited supplies the rate and eligibility.
    const locked = await query
      .select(
        sql`pg_advisory_xact_lock_shared(hashtextextended('core.placement-tool:' || tool_id::text, 0))`.as(
          'lock',
        ),
      )
      .limit(1)
      .executeTakeFirst();
    if (!locked) return [];
  }
  return (limit === undefined ? query : query.limit(limit)).execute();
}

export const operationColumns = [
  'id',
  'version',
  'operation_number as operationNumber',
  'name',
  'cycle_time_entry_value as cycleTimeEntryValue',
  'cycle_time_entry_unit as cycleTimeEntryUnit',
  'cycle_time_s as cycleTimeS',
  'retool_time_entry_value as retoolTimeEntryValue',
  'retool_time_entry_unit as retoolTimeEntryUnit',
  'fixed_time_entry_value as fixedTimeEntryValue',
  'fixed_time_entry_unit as fixedTimeEntryUnit',
  'lead_time_entry_value as leadTimeEntryValue',
  'lead_time_entry_unit as leadTimeEntryUnit',
  'retool_time_s as retoolTimeS',
  'fixed_time_s as fixedTimeS',
  'lead_time_s as leadTimeS',
  'oee_target_ratio as oeeTargetRatio',
  'pieces_per_cycle as piecesPerCycle',
  'cycles_per_piece as cyclesPerPiece',
  'send_ahead_quantity as sendAheadQuantity',
] as const;

export const equipmentColumns = [
  'id',
  'version',
  'routing_operation_id as routingOperationId',
  'equipment_id as equipmentId',
  'is_default as isDefault',
  'cycle_time_entry_value as cycleTimeEntryValue',
  'cycle_time_entry_unit as cycleTimeEntryUnit',
  'retool_time_entry_value as retoolTimeEntryValue',
  'retool_time_entry_unit as retoolTimeEntryUnit',
  'cycle_time_s as cycleTimeS',
  'retool_time_s as retoolTimeS',
  'pieces_per_cycle as piecesPerCycle',
  'cycles_per_piece as cyclesPerPiece',
] as const;

/** Placements use today's plant assignments, even for an older release. */
export function assignmentsForPlanning<DB>(
  transaction: Transaction<DB>,
  plant: string,
  ids: readonly string[],
  limit?: number,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const query = tx
    .selectFrom('core.active_operation_equipment')
    .select(equipmentColumns)
    .select(['code as machineCode', 'name as machineName'])
    .where('scope_id', '=', plant)
    .where(
      'equipment_id',
      'in',
      tx
        .selectFrom('core.equipment')
        .select('id')
        .where('scope_id', '=', plant)
        .where('is_plannable', '=', true),
    )
    .where(
      'routing_operation_id',
      'in',
      assignedOperations(tx, plant).select('id').where('id', 'in', ids),
    )
    .orderBy('is_default', 'desc')
    .orderBy('code');
  return (limit === undefined ? query : query.limit(limit)).execute();
}

/** Read the complete routing in one statement inside the caller's release transaction. */
export function routingForRelease<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  articleId: string,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  return assignedOperations(tx, plantId, articleId)
    .select(operationColumns)
    .select(
      assignedArticles(tx, plantId)
        .select('stock_unit')
        .where('id', '=', articleId)
        .as('stockUnit'),
    )
    .orderBy('operation_number')
    .execute();
}
