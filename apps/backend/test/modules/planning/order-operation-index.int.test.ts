// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenArticle, givenCompany } from '@northmes/backend/testing';
import { useTestDatabase } from '@northmes/testing';
import { describe, expect, it } from 'vitest';

describe('job lookups after a bulk load', () => {
  const db = useTestDatabase();
  it('#1100 reads a page without rescanning every operation for each job', async () => {
    const {
      plants: [plant],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    const article = await givenArticle(db.ownerUrl, { plants: [plant], code: 'A', name: 'Plate' });
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      async (tx) => {
        // Keep the insert and plan in one transaction so autoanalyze cannot change the test.
        const orders = await tx.query<{ id: string }>(
          `insert into planning.production_order
        (scope_id,article_id,number,status,quantity)
        select $1,$2,'A'||n,'released',1 from generate_series(1,1250) n returning id`,
          [plant, article],
        );
        await tx.query(
          `with ops as (
        insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
          name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
          cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
          send_ahead_quantity)
        select scope_id,id,n,number||'.'||n,'Saw',uuidv7(),1,1,90,90,'SECOND',0,60,0,1,1,0
        from planning.production_order cross join generate_series(1,4) n where scope_id=$1
        returning id
      ) insert into planning.job_order(scope_id,production_order_operation_id,quantity)
        select $1,id,1 from ops`,
          [plant],
        );
        const result = await tx.query<{ 'QUERY PLAN': { Plan: Record<string, number> }[] }>(
          `explain (analyze,buffers,format json) select id,production_order_id,sequence
        from planning.job_order_detail where scope_id=$1 and production_order_id=any($2::uuid[])
        order by production_order_id,sequence,id limit 5001`,
          [plant, orders.rows.slice(0, 100).map((row) => row.id)],
        );
        const plan = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
        expect(plan?.['Actual Rows']).toBe(400);
        // Allow 20 buffer visits per job in the plant, independent of host timing.
        const visits = Number(plan?.['Shared Hit Blocks']) + Number(plan?.['Shared Read Blocks']);
        expect(visits).toBeLessThan(100_000);
        const board = await tx.query<{ 'QUERY PLAN': { Plan: Record<string, number> }[] }>(
          `explain (analyze,buffers,format json) select id from planning.production_order
          where scope_id=$1 and id in (select distinct production_order_id from planning.job_order_detail
          where scope_id=$1 and status!='cancelled') order by number,id limit 101`,
          [plant],
        );
        const root = board.rows[0]?.['QUERY PLAN'][0]?.Plan;
        expect(root?.['Actual Rows']).toBe(101);
        expect(
          Number(root?.['Shared Hit Blocks']) + Number(root?.['Shared Read Blocks']),
        ).toBeLessThan(100_000);
      },
    );
  });
});
