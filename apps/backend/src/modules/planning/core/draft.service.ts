// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { DomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import { requestScope, reservationHolderName } from '../../core/public-api.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { plantRequired } from './input-error.ts';

export type DraftTx = Transaction<PlanningDatabase>;
export function draftScope() {
  const { companyId, plantId, principal } = requestScope('planning.jobOrder:lock');
  requestScope('planning.productionOrder:read');
  if (!plantId) throw plantRequired();
  return { companyId, plantId, owner: principal.userId };
}
export type DraftScope = ReturnType<typeof draftScope>;
export function conflict(code: string, jobOrderIds: string[] = []) {
  return new DomainError({
    code: `planning.${code}`,
    status: HttpStatus.CONFLICT,
    message: 'The schedule changed. Reload your draft and review the affected jobs.',
    details: { jobOrderIds },
  });
}
interface DraftRow {
  id: string;
  version: number;
  jobOrderId: string;
  displayNumber: string | null;
  productionOrderId: string;
  baseVersion: number;
  status: string;
  operationLocked: boolean;
  holderName: string | null;
  changedByName: string | null;
  holderId: string | null;
  heldByOther: boolean;
  holderIsMe: boolean;
  takenAt: Date | null;
  expiresAt: Date | null;
}
type Row = DraftRow &
  (
    | {
        kind: 'move';
        toolId: string | null;
        equipmentId: string;
        setupStartAt: Date;
        runStartAt: Date;
        endAt: Date;
        plannedSetupS: number;
        plannedRunS: number;
      }
    | { kind: 'split'; newJobOrderId: string; quantity: string }
  );

type DraftRecord = Row | { id: string; version: number; kind: null };

// Both the table and My draft evaluate lock expiry and stale versions here.
export function draftRows({ plantId, owner }: DraftScope) {
  return sql<DraftRecord>`select d.id,d.version,c.job_order_id as "jobOrderId",
    c.kind,c.new_job_order_id as "newJobOrderId",c.quantity,
    op.display_number || coalesce('.' || j.split_number,'') as "displayNumber",
    c.production_order_id as "productionOrderId",c.equipment_id as "equipmentId",c.tool_id as "toolId",
    c.planned_setup_s as "plannedSetupS",c.planned_run_s as "plannedRunS",
    c.setup_start_at as "setupStartAt",c.run_start_at as "runStartAt",c.end_at as "endAt",
    c.base_version as "baseVersion",l.holder_user_id as "holderId",l.taken_at as "takenAt",l.expires_at as "expiresAt",
    l.draft_id is not null and l.draft_id<>d.id and l.expires_at>statement_timestamp() as "heldByOther",
    l.holder_user_id is not distinct from d.owner_user_id as "holderIsMe",
    coalesce(op.is_locked,false) as "operationLocked", conflict.status,
    case when conflict.status='LOCK_LOST' and l.expires_at>statement_timestamp()
      then ${reservationHolderName(sql<string>`l.holder_user_id`)} end as "holderName",
    case when conflict.status='STALE' and not op.is_locked and j.planning_version>c.base_version
      then ${reservationHolderName(sql<string>`j.planning_actor_id`)} end as "changedByName"
    from planning.draft d left join planning.draft_change c on c.draft_id=d.id
    left join planning.job_order j on j.id=c.job_order_id and j.scope_id=d.scope_id
    left join planning.production_order_operation op on op.id=j.production_order_operation_id and op.scope_id=d.scope_id
    left join planning.soft_lock l on l.production_order_id=c.production_order_id and l.scope_id=d.scope_id
    cross join lateral (select case when j.id is null or j.status='cancelled' then 'ROW_GONE'
         when j.status<>'planned' then 'STARTED'
         when op.is_locked then 'STALE'
         when coalesce(j.planning_version,j.version)>c.base_version or j.version<c.base_version then 'STALE'
         when l.draft_id is distinct from d.id or l.expires_at<=statement_timestamp() then 'LOCK_LOST'
         else 'OK' end as status) conflict
    where d.scope_id=${plantId} and d.owner_user_id=${owner}`;
}

// Read the version and changes together so a second tab cannot pair old moves with a new version.
export async function readDraft(tx: DraftTx, scope: DraftScope) {
  const { rows } = await sql<DraftRecord>`${draftRows(scope)} order by c.job_order_id`.execute(tx);
  return {
    id: rows[0]?.id,
    version: rows[0]?.version ?? 0,
    changes: rows.filter((row) => row.kind === 'move'),
    splits: rows.filter((row) => row.kind === 'split'),
  };
}

export async function lockPlan(tx: DraftTx, plantId: string) {
  await tx
    .insertInto('planning.plant_plan_state')
    .values({ scope_id: plantId })
    .onConflict((c) => c.column('scope_id').doNothing())
    .execute();
  await tx
    .selectFrom('planning.plant_plan_state')
    .select('revision')
    .where('scope_id', '=', plantId)
    .forUpdate()
    .executeTakeFirstOrThrow();
}

export async function lockDraft(tx: DraftTx, scope: DraftScope, version: number) {
  await lockPlan(tx, scope.plantId);
  const current = await readDraft(tx, scope);
  if (version !== current.version) throw conflict('draft_stale');
  return current;
}

@Injectable()
export class DraftService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<PlanningDatabase>) {}
  mine() {
    const scope = draftScope();
    return this.db.transaction((tx) => readDraft(tx, scope));
  }
}
