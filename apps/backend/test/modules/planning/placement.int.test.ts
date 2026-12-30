// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { givenArticle, givenCompany, queryAsCore } from '@northmes/backend/testing';
import { runSecondsFor } from '@northmes/planning-domain';
import { useTestDatabase } from '@northmes/testing';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  persistPlacement,
  preparePlacement,
} from '../../../src/modules/planning/core/placement.ts';
import type { PlanningDatabase } from '../../../src/modules/planning/infrastructure/database.ts';

describe('E07-S05 placement', () => {
  const db = useTestDatabase();
  let app: Kysely<PlanningDatabase>;
  beforeAll(async () => {
    await queryAsCore(
      db.ownerUrl,
      `create or replace function core.clock_now() returns timestamptz language sql stable
       as $$ select timestamptz '2030-01-07T07:00Z' $$`,
    );
    const pool = new Pool({ connectionString: db.appUrl });
    pool.on('error', () => {});
    app = new Kysely({ dialect: new PostgresDialect({ pool }) });
  });
  afterAll(async () => {
    await app?.destroy();
  });

  async function fixture(status = 'planned', quantity = 3, fixed = 60) {
    const {
      company,
      plants: [plant],
    } = await givenCompany(db.ownerUrl);
    if (!plant) throw new Error('Missing plant');
    const article = await givenArticle(db.ownerUrl, { code: 'A', name: 'Board', plants: [plant] });
    const equipmentId = randomUUID();
    const jobOrderId = randomUUID();
    const productionOrderId = randomUUID();
    const source = randomUUID();
    const move = { equipmentId, jobOrderId, setupStartAt: '2030-01-07T08:55:00Z', baseVersion: 1 };
    function run<T>(fn: (tx: Transaction<PlanningDatabase>) => Promise<T>) {
      return app.transaction().execute(async (tx) => {
        const scopes = `{${company},${plant}}`;
        await sql`select set_config('northmes.read_scopes',${scopes},true),
          set_config('northmes.write_scopes',${scopes},true)`.execute(tx);
        return fn(tx);
      });
    }
    await run(async (tx) => {
      await sql`with route as (
        insert into core.routing(scope_id, article_id, article_edit_scope_id)
        values (${company},${article},${plant}) returning id
      ) insert into core.routing_operation(id,scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
        select ${source},${company},id,10,'Saw',90,'SECOND' from route`.execute(tx);
      await sql`with grp as (
        insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
        select company_id,id,span,'G','Saws','palette-1','set' from core.scope where id=${plant}
        returning id,scope_id,scope_span,company_id
      ) insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id)
        select ${equipmentId},company_id,scope_id,scope_span,'S','Saw',id from grp`.execute(tx);
      await sql`insert into core.operation_equipment(scope_id,company_id,scope_span,ref_span,routing_operation_id,equipment_id,
        cycle_time_entry_value,cycle_time_entry_unit,pieces_per_cycle,retool_time_entry_value,retool_time_entry_unit)
        select id,company_id,span,span,${source},${equipmentId},60,'PIECES_PER_HOUR',2,3,'MINUTE'
        from core.scope where id=${plant}`.execute(tx);
      await sql`update core.plant set time_zone='UTC',production_day_start='08:00' where id=${plant}`.execute(
        tx,
      );
      await sql`with c as (
        insert into core.calendar(scope_id,name,is_default) values (${plant},'Default',true) returning id
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select ${plant},id,'2030-01-07',1,'anchored' from c returning id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select ${plant},id,0,1,1,'08:00','09:00' from v`.execute(tx);
      await sql`insert into planning.production_order(id,scope_id,number,article_id,quantity,status)
        values (${productionOrderId},${plant},'PO',${article},${quantity},'released')`.execute(tx);
      await sql`with op as (
        insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
          name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
          cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
          send_ahead_quantity,oee_target_ratio)
        values (${plant},${productionOrderId},1,'PO.10','Saw',${source},1,${quantity},90,90,'SECOND',0,${fixed},0,1,1,0,0.5)
        returning id
      ) insert into planning.job_order(id,scope_id,production_order_operation_id,quantity,status)
        select ${jobOrderId},${plant},id,${quantity},${status} from op`.execute(tx);
    });
    return { plant, productionOrderId, move, run };
  }

  it('refuses another plant even when the transaction can read the job', async () => {
    const { run, move } = await fixture();
    await expect(run((tx) => preparePlacement(tx, randomUUID(), move))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('#1158 refuses both a preview and a previously prepared placement after a hard lock', async () => {
    const { run, plant, move } = await fixture();
    const prepared = await run((tx) => preparePlacement(tx, plant, move));
    await run((tx) =>
      sql`update planning.production_order_operation set is_locked=true where scope_id=${plant}`.execute(
        tx,
      ),
    );
    await expect(run((tx) => persistPlacement(tx, plant, prepared))).rejects.toMatchObject({
      code: 'planning.job_order.pinned',
    });
    await expect(run((tx) => preparePlacement(tx, plant, move))).rejects.toMatchObject({
      code: 'planning.job_order.pinned',
    });
  });

  it('refuses a started job even at its current version', async () => {
    const { run, plant, move } = await fixture('active');
    await expect(run((tx) => preparePlacement(tx, plant, move))).rejects.toMatchObject({
      status: 412,
    });
  });

  it('uses the machine calendar and flags the frozen window after snapping to work', async () => {
    const { run, plant, move } = await fixture();
    await run(async (tx) => {
      await sql`insert into core.settings_change(scope_id,module_id,version,overrides,actor_id,reason)
        values (${plant},'planning',1,'{"frozenHours":4,"planningFactorSource":"none"}',${randomUUID()},'fixture')`.execute(
        tx,
      );
      const calendar = randomUUID();
      await sql`insert into core.calendar(id,scope_id,name,is_default) values (${calendar},${plant},'Late',false)`.execute(
        tx,
      );
      await sql`update core.equipment set calendar_id=${calendar} where id=${move.equipmentId}`.execute(
        tx,
      );
      await sql`with v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        values (${plant},${calendar},'2030-01-07',1,'anchored') returning id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select ${plant},id,0,1,1,'10:00','12:00' from v`.execute(tx);
    });
    expect(await run((tx) => preparePlacement(tx, plant, move))).toMatchObject({
      setupStartAt: new Date('2030-01-07T10:00Z'),
      endAt: new Date('2030-01-07T10:06Z'),
      frozenWindow: true,
    });
    expect(
      await run((tx) =>
        preparePlacement(tx, plant, { ...move, setupStartAt: '2030-01-07T11:00Z' }),
      ),
    ).toMatchObject({ frozenWindow: false });
  });

  it('refuses a stale version, an unassigned machine and a machine no longer plannable', async () => {
    const { run, plant, move } = await fixture();
    await expect(
      run((tx) => preparePlacement(tx, plant, { ...move, baseVersion: 2 })),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      run((tx) => preparePlacement(tx, plant, { ...move, equipmentId: randomUUID() })),
    ).rejects.toMatchObject({ status: 412 });
    await run((tx) =>
      sql`update core.equipment set is_plannable=false where id=${move.equipmentId}`.execute(tx),
    );
    await expect(run((tx) => preparePlacement(tx, plant, move))).rejects.toMatchObject({
      status: 412,
    });
  });

  it('uses the assignment overrides, released fixed time and OEE across a closed week', async () => {
    const { run, plant, move, productionOrderId } = await fixture();
    expect(await run((tx) => preparePlacement(tx, plant, move))).toMatchObject({
      ...move,
      productionOrderId,
      setupStartAt: new Date(move.setupStartAt),
      runStartAt: new Date('2030-01-07T08:59Z'),
      endAt: new Date('2030-01-14T08:03Z'),
      rates: { cycleSeconds: 60, retoolSeconds: 180, fixedSeconds: 60, planningFactor: 0.5 },
    });
  });

  it('refuses an invalid released setup time before scheduling', async () => {
    const { run, plant, move } = await fixture('planned', 3, -1);
    await expect(run((tx) => preparePlacement(tx, plant, move))).rejects.toMatchObject({
      code: 'planning.job_order.invalid_rates',
    });
  });
  it('reproduces the exact duration from frozen reciprocal rates after reload', async () => {
    const { run, plant, move } = await fixture('planned', 7);
    await run((tx) =>
      sql`update core.operation_equipment set cycle_time_entry_value=7,pieces_per_cycle=1 where scope_id=${plant}`.execute(
        tx,
      ),
    );
    const p = await run((tx) => preparePlacement(tx, plant, move));
    await run((tx) => persistPlacement(tx, plant, p));
    const {
      rows: [saved],
    } = await run((tx) =>
      sql<{ value: number; unit: 'PIECES_PER_HOUR'; seconds: number }>`
      select cycle_time_entry_value as value,cycle_time_entry_unit as unit,cycle_time_s as seconds
      from planning.job_order where id=${move.jobOrderId}`.execute(tx),
    );
    if (!saved) throw new Error('Missing placement');
    expect(saved).toMatchObject({ value: 7, unit: 'PIECES_PER_HOUR' });
    expect(p.rates.plannedRunS).toBe(7200);
    expect(
      runSecondsFor(7, { ...p.rates, cycleSeconds: saved.seconds, cycleTimeEntry: saved }),
    ).toBe(p.rates.plannedRunS);
  });

  it('changes the operation to planned only after the last unfinished job is placed', async () => {
    const { run, plant, move } = await fixture();
    const second = randomUUID();
    await run((tx) =>
      sql`insert into planning.job_order(id,scope_id,production_order_operation_id,quantity)
      select ${second},scope_id,production_order_operation_id,1 from planning.job_order where id=${move.jobOrderId}`.execute(
        tx,
      ),
    );
    const place = async (jobOrderId: string) =>
      run(async (tx) => {
        await persistPlacement(
          tx,
          plant,
          await preparePlacement(tx, plant, { ...move, jobOrderId }),
        );
        return (
          await sql`select status from planning.production_order_operation where scope_id=${plant}`.execute(
            tx,
          )
        ).rows;
      });
    expect(await place(move.jobOrderId)).toEqual([{ status: 'registered' }]);
    expect(await place(second)).toEqual([{ status: 'planned' }]);
  });

  it('freezes rates on placement, skips a no-op and refuses a concurrent change', async () => {
    const { run, plant, move } = await fixture();
    const p = await run((tx) => preparePlacement(tx, plant, move));
    expect(await run((tx) => persistPlacement(tx, plant, p))).toBe(true);
    await expect(run((tx) => persistPlacement(tx, plant, p))).rejects.toMatchObject({
      status: 409,
    });
    expect(await run((tx) => persistPlacement(tx, plant, { ...p, baseVersion: 2 }))).toBe(false);
    const { rows } = await run((tx) =>
      sql`select version,equipment_id,setup_start_at,run_start_at,end_at,
      cycle_time_s,planned_setup_s,planned_run_s,ideal_seconds_per_piece,planning_factor
      from planning.job_order where id=${move.jobOrderId}`.execute(tx),
    );
    expect(rows).toEqual([
      {
        version: 2,
        equipment_id: move.equipmentId,
        setup_start_at: p.setupStartAt,
        run_start_at: p.runStartAt,
        end_at: p.endAt,
        cycle_time_s: 60,
        planned_setup_s: 240,
        planned_run_s: 240,
        ideal_seconds_per_piece: 30,
        planning_factor: 0.5,
      },
    ]);
    await expect(
      run((tx) =>
        sql`update planning.job_order set end_at=null where id=${move.jobOrderId}`.execute(tx),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      run((tx) =>
        sql`update planning.job_order set scope_id=${randomUUID()} where id=${move.jobOrderId}`.execute(
          tx,
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const other = await fixture();
    await expect(
      run((tx) =>
        sql`update planning.job_order set equipment_id=${other.move.equipmentId} where id=${move.jobOrderId}`.execute(
          tx,
        ),
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });
});
