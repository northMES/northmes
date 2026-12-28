// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type breakSoftLock, draftChanged, lockChanged } from '@northmes/planning-contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import { conflict, draftScope, lockDraft, readDraft } from '../draft.service.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { beginEdit, type DraftContext } from './replace-draft.handler.ts';

export const breakSoftLockHandler = {
  async handle(
    { version, productionOrderId, expectedHolderId, reason }: z.output<typeof breakSoftLock.input>,
    { tx, publish }: DraftContext,
  ) {
    const scope = draftScope();
    const { plantId, owner } = scope;
    await lockDraft(tx, scope, version);
    const { draft, idle } = await beginEdit(tx, scope);
    const transfer =
      await sql`update planning.soft_lock set holder_user_id=${owner},draft_id=${draft.id},
   taken_at=statement_timestamp(),expires_at=statement_timestamp()+${idle}::int * interval '1 second'
   where scope_id=${plantId} and production_order_id=${productionOrderId} and holder_user_id=${expectedHolderId}
     and holder_user_id<>${owner} and expires_at>statement_timestamp() returning id`.execute(tx);
    if (!transfer.rows.length) throw conflict('lock_changed');
    await sql`insert into planning.lock_transfer(scope_id,production_order_id,previous_holder_id,actor_id,reason)
    values(${plantId},${productionOrderId},${expectedHolderId},${owner},${reason})`.execute(tx);
    const revision = await advancePlanRevision(tx, plantId, publish);
    await publish(
      lockChanged,
      { id: productionOrderId, version: Number(revision), scopeId: plantId },
      { held: true },
    );
    await publish(
      draftChanged,
      { id: draft.id, version: draft.version, scopeId: plantId },
      { plantId },
    );
    return readDraft(tx, scope);
  },
};
