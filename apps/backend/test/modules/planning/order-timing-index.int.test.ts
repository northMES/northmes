// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenArticle, givenCompany } from '@northmes/backend/testing';
import { useTestDatabase } from '@northmes/testing';
import { describe, expect, it } from 'vitest';

describe('job list timing after a bulk load', () => {
  const db = useTestDatabase();
  it('#94 reads whole-order timing without scanning all plant operations per order', async () => {
    const {
      plants: [plant],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    const article = await givenArticle(db.ownerUrl, { plants: [plant], code: 'T', name: 'Plate' });
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      async (tx) => {
        // Keep the bulk load and plan in one transaction so autoanalyze cannot change the plan.
        await tx.query(
          `with orders as (
             insert into planning.production_order(scope_id,article_id,number,status,quantity,deadline_date)
             select $1,$2,'T'||i,'released',1,'2030-01-07' from generate_series(1,5000) i
             returning id,scope_id,number
           ), ops as (
             insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
               name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
               cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
               send_ahead_quantity)
             select scope_id,id,n,number||'.'||n,'Saw',uuidv7(),1,1,90,90,'SECOND',0,60,0,1,1,0
             from orders cross join generate_series(1,2) n returning id
           ) insert into planning.job_order(scope_id,production_order_operation_id,quantity)
             select $1,id,1 from ops`,
          [plant, article],
        );
        const result = await tx.query<{ 'QUERY PLAN': { Plan: Record<string, number> }[] }>(
          `explain (analyze,buffers,timing off,format json)
           select po.id,case when bool_and(j.end_at is not null) filter (where j.status is distinct from 'cancelled')
             then max(j.end_at) filter (where j.status <> 'cancelled') end
           from planning.production_order po
           left join planning.production_order_operation op on op.production_order_id=po.id
           left join planning.job_order j on j.production_order_operation_id=op.id
           where po.scope_id=$1 and po.id in (
             select production_order_id from planning.job_order_detail
             where scope_id=$1 and status not in ('finished','cancelled')
           ) group by po.id limit 5001`,
          [plant],
        );
        const plan = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
        expect(plan?.['Actual Rows']).toBe(5000);
        // Allow 20 buffer visits per job, independent of host timing.
        expect(
          Number(plan?.['Shared Hit Blocks']) + Number(plan?.['Shared Read Blocks']),
        ).toBeLessThan(200_000);
      },
    );
  });
});
