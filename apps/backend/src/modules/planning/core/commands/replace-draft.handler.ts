// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import {
  draftChanged,
  draftMoves,
  draftSplits,
  lockChanged,
  lockRenewed,
  type replaceDraft,
  resolvePlanningSettings,
} from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { DomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { SettingsDatabase } from '../../../core/public-api.ts';
import {
  conflict,
  type DraftScope,
  type DraftTx,
  draftScope,
  lockDraft,
  readDraft,
} from '../draft.service.ts';
import { invalidInput } from '../input-error.ts';
import { matchesDraftStart, preparePlacement } from '../placement.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { loadSettings } from '../settings.service.ts';
import { splitSource } from '../split.ts';

export type DraftContext = { tx: DraftTx; publish: HandlerContext['publish'] };
type Input = z.output<typeof replaceDraft.input>;
function expandMove(row: unknown) {
  if (!Array.isArray(row) || (row.length !== 4 && row.length !== 5)) return row;
  const [jobOrderId, equipmentId, baseVersion, setupStartAt, toolId] = row;
  return {
    jobOrderId,
    equipmentId,
    baseVersion,
    setupStartAt,
    ...(row.length === 5 && { toolId }),
  };
}

function decode(text: string) {
  try {
    const rows: unknown = JSON.parse(text);
    if (!Array.isArray(rows) || rows.length > 5000) throw new RangeError();
    return draftMoves.parse(rows.map(expandMove)).map((move) => ({
      ...move,
      ...(move.toolId && { toolId: move.toolId.toLowerCase() }),
      jobOrderId: move.jobOrderId.toLowerCase(),
      equipmentId: move.equipmentId.toLowerCase(),
    }));
  } catch {
    throw invalidInput(
      'planning.draft.invalid_moves',
      'Provide one move per job with its version, machine and UTC setup start.',
      'moves',
    );
  }
}

// Match PostgreSQL numeric(18,6) text without rounding through a floating-point number.
function canonicalQuantity(quantity: string) {
  const [whole = '', fraction = ''] = quantity.split('.');
  return `${BigInt(whole)}.${fraction.padEnd(6, '0')}`;
}

function decodeSplits(text: string) {
  try {
    return draftSplits.parse(JSON.parse(text)).map((row) => ({
      ...row,
      jobOrderId: row.jobOrderId.toLowerCase(),
      newJobOrderId: row.newJobOrderId.toLowerCase(),
      quantity: canonicalQuantity(row.quantity),
    }));
  } catch {
    throw invalidInput(
      'planning.draft.invalid_splits',
      'Provide the source job, version, new job ID and positive decimal quantity.',
      'splits',
    );
  }
}

export async function beginEdit(tx: DraftTx, scope: DraftScope) {
  const { plantId, owner } = scope;
  const {
    rows: [draft],
  } = await sql<{ id: string; version: number }>`insert into planning.draft(scope_id,owner_user_id)
   values (${plantId},${owner}) on conflict(scope_id,owner_user_id) do update set owner_user_id=excluded.owner_user_id
   returning id,version`.execute(tx);
  if (!draft) throw conflict('draft_stale');
  const { plant, company } = await loadSettings(
    tx as unknown as Transaction<SettingsDatabase>,
    scope,
  );
  const idle =
    resolvePlanningSettings(company.overrides, plant.overrides).values.softLockIdleExpiry ?? 900;
  return { draft, idle };
}

export async function writeDraft(
  { tx, publish }: DraftContext,
  scope: DraftScope,
  edits: (z.output<typeof draftMoves>[number] | z.output<typeof draftSplits>[number])[],
  current: Awaited<ReturnType<typeof readDraft>>,
  action: 'replace' | 'commit' = 'replace',
) {
  const { plantId, owner } = scope;
  const { draft, idle } = await beginEdit(tx, scope);
  const previousTools = new Map(current.changes.map((row) => [row.jobOrderId, row.toolId]));
  edits = edits.map((move) =>
    !('quantity' in move) && move.toolId === undefined && previousTools.has(move.jobOrderId)
      ? { ...move, toolId: previousTools.get(move.jobOrderId) }
      : move,
  );
  const reserved = new Set<string>();
  const previous = [...current.changes, ...current.splits];
  const prior = new Map(previous.map((row) => [row.jobOrderId, row]));
  const retained = new Set<string>();
  for (const move of edits) {
    const row = prior.get(move.jobOrderId);
    // Reapply validates the new version and recalculates the duration.
    if (!row || row.baseVersion !== move.baseVersion) continue;
    // Only try to retake a lost reservation when no other planner still holds it.
    if (row.status === 'OK' || (row.status === 'LOCK_LOST' && !row.heldByOther)) continue;
    if ('quantity' in move) {
      if (
        row.kind === 'split' &&
        row.newJobOrderId === move.newJobOrderId &&
        row.quantity === move.quantity
      )
        retained.add(move.jobOrderId);
    } else if (
      row.kind === 'move' &&
      row.equipmentId === move.equipmentId &&
      row.toolId === move.toolId &&
      (await matchesDraftStart(tx, plantId, move, row.setupStartAt))
    ) {
      retained.add(move.jobOrderId);
    }
  }
  const prepared = [];
  for (const move of edits) {
    if (retained.has(move.jobOrderId)) continue;
    const row = prior.get(move.jobOrderId);
    if ('quantity' in move) {
      const source = await splitSource(tx, plantId, move);
      prepared.push({ move, p: { productionOrderId: source.production_order_id, split: move } });
      continue;
    }
    const previousMove = row?.kind === 'move' ? row : undefined;
    try {
      const p = await preparePlacement(tx, plantId, move, { previous: previousMove });
      prepared.push({ move, p });
    } catch (error) {
      // Preserve the stored times while another tool is corrected. Save checks every choice.
      if (
        !(error instanceof DomainError) ||
        error.code !== 'planning.job_order.tool_unavailable' ||
        !previousMove ||
        previousMove.toolId !== move.toolId ||
        previousMove.equipmentId !== move.equipmentId ||
        previousMove.baseVersion !== move.baseVersion ||
        !(await matchesDraftStart(tx, plantId, move, previousMove.setupStartAt))
      )
        throw error;
      retained.add(move.jobOrderId);
      prepared.push({
        move,
        p: { productionOrderId: previousMove.productionOrderId, lockOnly: true },
      });
    }
  }
  await sql`delete from planning.draft_change where draft_id=${draft.id} and not(job_order_id=any(${[...retained]}::uuid[]))`.execute(
    tx,
  );
  let acquiredLock = false;
  for (const { move, p } of prepared) {
    if (!reserved.has(p.productionOrderId)) {
      const acquired = await sql<{
        taken: boolean;
        order_version: number;
      }>`insert into planning.soft_lock as l(scope_id,production_order_id,draft_id,holder_user_id,taken_at,expires_at)
    values (${plantId},${p.productionOrderId},${draft.id},${owner},statement_timestamp(),statement_timestamp()+${idle}::int * interval '1 second')
    on conflict(production_order_id) do update set draft_id=excluded.draft_id,holder_user_id=excluded.holder_user_id,
     id=case when l.expires_at>excluded.taken_at then l.id else excluded.id end,
     taken_at=case when l.draft_id=excluded.draft_id and l.expires_at>excluded.taken_at then l.taken_at else excluded.taken_at end,expires_at=excluded.expires_at
     where l.draft_id=excluded.draft_id or l.expires_at<=excluded.taken_at returning taken_at=statement_timestamp() as taken,
       (select o.version from planning.production_order o where o.id=l.production_order_id) as order_version`.execute(
        tx,
      );
      const lock = acquired.rows[0];
      if (!lock) throw conflict('order_locked', [move.jobOrderId]);
      if (lock.taken) {
        acquiredLock = true;
        await publish(
          lockChanged,
          { id: p.productionOrderId, version: lock.order_version, scopeId: plantId },
          { held: true },
        );
      } else {
        await publish(
          lockRenewed,
          { id: p.productionOrderId, version: lock.order_version, scopeId: plantId },
          {},
        );
      }
      reserved.add(p.productionOrderId);
    }
    if ('lockOnly' in p) continue;
    if ('split' in p) {
      await sql`insert into planning.draft_change(scope_id,draft_id,owner_user_id,job_order_id,production_order_id,
        base_version,kind,new_job_order_id,quantity)
        values(${plantId},${draft.id},${owner},${move.jobOrderId},${p.productionOrderId},${move.baseVersion},
        'split',${p.split.newJobOrderId},${p.split.quantity})`.execute(tx);
      continue;
    }
    await sql`insert into planning.draft_change(scope_id,draft_id,owner_user_id,job_order_id,production_order_id,
     base_version,equipment_id,tool_id,setup_start_at,run_start_at,end_at,planned_setup_s,planned_run_s)
     values(${plantId},${draft.id},${owner},${move.jobOrderId},${p.productionOrderId},${move.baseVersion},
        ${p.equipmentId},${p.toolId},${p.setupStartAt.toISOString()},${p.runStartAt.toISOString()},${p.endAt.toISOString()},${p.rates.plannedSetupS},${p.rates.plannedRunS})`.execute(
      tx,
    );
  }
  // A transfer can precede the recipient's first move. Only an explicit discard
  // or removal of the last existing move should release the order.
  const previousOrders = [...new Set(previous.map((row) => row.productionOrderId))];
  const released = await sql<{
    production_order_id: string;
    order_version: number;
  }>`delete from planning.soft_lock l where l.draft_id=${draft.id}
   and (${action === 'replace' && edits.length === 0} or l.production_order_id=any(${previousOrders}::uuid[]))
   and not exists (select 1 from planning.draft_change c
     where c.draft_id=l.draft_id and c.production_order_id=l.production_order_id)
   returning l.production_order_id,(select o.version from planning.production_order o where o.id=l.production_order_id) as order_version`.execute(
    tx,
  );
  for (const row of released.rows)
    await publish(
      lockChanged,
      { id: row.production_order_id, version: row.order_version, scopeId: plantId },
      { held: false },
    );
  await publish(
    draftChanged,
    { id: draft.id, version: draft.version, scopeId: plantId },
    { plantId },
  );
  return acquiredLock || released.rows.length > 0;
}

export const replaceDraftHandler = {
  async handle(input: Input, context: DraftContext) {
    const scope = draftScope();
    const moves = decode(input.moves);
    const current = await lockDraft(context.tx, scope, input.version);
    const splits = input.splits === undefined ? current.splits : decodeSplits(input.splits);
    const edits = [...moves, ...splits];
    if (!edits.length && !current.id) return current;
    const ids = [...edits.map((row) => row.jobOrderId), ...splits.map((row) => row.newJobOrderId)];
    if (edits.length > 5000 || new Set(ids).size !== ids.length)
      throw invalidInput(
        'planning.draft.invalid_changes',
        'Provide up to 5,000 changes with distinct job IDs.',
      );
    const locksChanged = await writeDraft(context, scope, edits, current);
    const next = await readDraft(context.tx, scope);
    if (locksChanged) await advancePlanRevision(context.tx, scope.plantId);
    return next;
  },
};
