// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { DraftTx } from './draft.service.ts';
import type { PreparedPlacement } from './placement.ts';
import { precedenceConflicts } from './precedence-conflicts.ts';

interface ScheduleConflict {
  jobOrderId: string;
  otherId: string | null;
  kind: string;
}

const reviewLimit = 200;
function checkSize(count: number) {
  if (count > reviewLimit)
    throw new DomainError({
      code: 'planning.too_many_conflicts',
      status: HttpStatus.CONFLICT,
      message: 'More than 200 conflicts. Resolve conflicts or save fewer moves together.',
    });
}

/** Compare the final positions together. A move can vacate a slot another move needs. */
export async function scheduleConflicts(
  tx: DraftTx,
  plant: string,
  placements: PreparedPlacement[],
  previousEnds = new Map<string, Date>(),
) {
  const moves = placements.map((p) => ({
    id: p.jobOrderId,
    machine: p.equipmentId,
    start_at: p.setupStartAt,
    end_at: p.endAt,
    old_end: previousEnds.get(p.jobOrderId),
  }));
  const { rows } = await sql<ScheduleConflict>`with moves as (
  select * from jsonb_to_recordset(${JSON.stringify(moves)}::jsonb)
   as m(id uuid,machine uuid,start_at timestamptz,end_at timestamptz,old_end timestamptz)
 ), positions as (
  select j.id,
    coalesce(m.machine,j.equipment_id) machine,coalesce(m.start_at,j.setup_start_at) start_at,
    coalesce(m.end_at,j.end_at) end_at,
    m.id is not null as moved,j.equipment_id old_machine,j.setup_start_at old_start,coalesce(m.old_end,j.end_at) old_end
  from planning.job_order j
  left join moves m on m.id=j.id
  where j.scope_id=${plant} and j.status<>'cancelled' and
    (m.id is not null or j.equipment_id in (select machine from moves))
 )
 select a.id as "jobOrderId",b.id as "otherId",'OVERLAP' as kind
 from positions a join positions b on a.machine=b.machine and a.id<>b.id
 where a.moved and a.start_at<b.end_at and b.start_at<a.end_at
   and (not b.moved or a.id<b.id)
   and (a.old_machine=a.machine and b.old_machine=a.machine and a.old_start<b.old_end and b.old_start<a.old_end) is not true
   limit ${reviewLimit + 1}
  `.execute(tx);
  checkSize(rows.length);
  const {
    rows: [clock],
  } = await sql<{ now: Date }>`select core.clock_now() as now`.execute(tx);
  if (!clock) throw new Error('Missing plant clock');
  for (const p of placements) {
    if (p.setupStartAt < clock.now)
      rows.push({ kind: 'PAST', jobOrderId: p.jobOrderId, otherId: null });
    if (p.frozenWindow) rows.push({ kind: 'FROZEN', jobOrderId: p.jobOrderId, otherId: null });
    checkSize(rows.length);
  }
  for (const conflict of await precedenceConflicts(
    tx,
    plant,
    placements,
    reviewLimit - rows.length + 1,
  )) {
    rows.push(conflict);
    checkSize(rows.length);
  }
  return rows;
}
