// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { givenArticle, givenCompany } from '@northmes/backend/testing';
import { useTestDatabase } from '@northmes/testing';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DraftTx } from '../../../src/modules/planning/core/draft.service.ts';
import { operationWaits } from '../../../src/modules/planning/core/operation-waits.ts';
import {
  type PreparedPlacement,
  persistPlacement,
} from '../../../src/modules/planning/core/placement.ts';
import { scheduleConflicts } from '../../../src/modules/planning/core/schedule-conflicts.ts';
import type { PlanningDatabase } from '../../../src/modules/planning/infrastructure/database.ts';

const at = (time: string) => new Date(`2030-01-07T${time}:00Z`);

describe('E07-S05 precedence after a move', () => {
  const db = useTestDatabase();
  let app: Kysely<PlanningDatabase>;
  beforeAll(() => {
    const pool = new Pool({ connectionString: db.appUrl });
    pool.on('error', () => {});
    app = new Kysely({
      dialect: new PostgresDialect({ pool }),
    });
  });
  afterAll(async () => {
    await app?.destroy();
  });

  async function fixture({
    send = 0 as number | string,
    quantity = 4,
    lead = 0,
    previousLead = 0,
    operationCycle = 600,
    working = false,
    overlap = true,
  } = {}) {
    const {
      company,
      plants: [plant],
    } = await givenCompany(db.ownerUrl);
    if (!plant) throw new Error('Missing plant');
    const article = await givenArticle(db.ownerUrl, { code: 'A', name: 'Plate', plants: [plant] });
    const order = randomUUID(),
      first = randomUUID(),
      second = randomUUID();
    const saw = randomUUID(),
      mill = randomUUID(),
      late = randomUUID();
    function run<T>(fn: (tx: DraftTx) => Promise<T>) {
      return app.transaction().execute(async (tx) => {
        const scopes = `{${company},${plant}}`;
        await sql`select set_config('northmes.read_scopes',${scopes},true),
          set_config('northmes.write_scopes',${scopes},true)`.execute(tx);
        return fn(tx);
      });
    }
    await run(async (tx) => {
      await sql`update core.plant set time_zone='UTC',production_day_start='08:00' where id=${plant}`.execute(
        tx,
      );
      await sql`insert into core.settings_change(scope_id,module_id,version,overrides,actor_id,reason)
        values (${plant},'planning',1,${JSON.stringify({ leadTimeBasis: working ? 'working' : 'elapsed', retoolOverlapsLeadTime: overlap })}::jsonb,uuidv7(),'fixture')`.execute(
        tx,
      );
      await sql`with c as (
        insert into core.calendar(id,scope_id,name,is_default) values
          (uuidv7(),${plant},'Default',true),(${late},${plant},'Mill',false) returning id
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select ${plant},id,'2030-01-07',1,'anchored' from c returning id,calendar_id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select ${plant},id,0,1,1,case when calendar_id=${late} then time '08:30' else time '08:00' end,'16:00' from v`.execute(
        tx,
      );
      await sql`with grp as (
        insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
        select company_id,id,span,'G','Machines','palette-1','set' from core.scope where id=${plant}
        returning id,scope_id,scope_span,company_id
      ) insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id,calendar_id)
        select m.id,company_id,scope_id,scope_span,m.name,m.name,grp.id,m.calendar_id from grp
        cross join (values (${saw}::uuid,'Saw',null::uuid),(${mill}::uuid,'Mill',${late}::uuid)) m(id,name,calendar_id)`.execute(
        tx,
      );
      await sql`insert into planning.production_order(id,scope_id,number,article_id,quantity,status)
        values (${order},${plant},'PO',${article},${quantity},'released')`.execute(tx);
      await sql`with op as (
        insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
          name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
          cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,send_ahead_quantity)
        select ${plant},${order},n,n::text,'Step',uuidv7(),1,${quantity},${operationCycle},${operationCycle},'SECOND',0,0,
          case when n=1 then ${previousLead}::float8 else ${lead}::float8 end,1,1,case when n=1 then ${send}::numeric else 0 end
        from generate_series(1,2) n returning id,sequence
      ) insert into planning.job_order(id,scope_id,production_order_operation_id,quantity)
        select case when sequence=1 then ${first}::uuid else ${second}::uuid end,${plant},id,${quantity} from op`.execute(
        tx,
      );
      await sql`update planning.job_order set equipment_id=${saw},setup_start_at=${at('08:00')},run_start_at=${at('08:00')},
        end_at=${at('08:40')},cycle_time_entry_value=600,cycle_time_entry_unit='SECOND',
        cycle_time_s=600,pieces_per_cycle=1,cycles_per_piece=1,retool_time_s=0,
        fixed_time_s=0,planning_factor=1,planned_run_s=2400 where id=${first}`.execute(tx);
    });
    function move(
      jobOrderId: string,
      start: string,
      end: string,
      setup = start,
    ): PreparedPlacement {
      return {
        jobOrderId,
        productionOrderId: order,
        baseVersion: jobOrderId === first ? 2 : 1,
        equipmentId: jobOrderId === first ? saw : mill,
        previousToolId: null,
        toolId: null,
        setupStartAt: at(setup),
        runStartAt: at(start),
        endAt: at(end),
        frozenWindow: false,
        rates: {
          cycleSeconds: 600,
          cycleTimeEntry: { value: 600, unit: 'SECOND' },
          planningFactor: 1,
          piecesPerCycle: '1',
          cyclesPerPiece: '1',
          retoolSeconds: (at(start).getTime() - at(setup).getTime()) / 1000,
          fixedSeconds: 0,
          plannedSetupS: (at(start).getTime() - at(setup).getTime()) / 1000,
          plannedRunS: (at(end).getTime() - at(start).getTime()) / 1000,
        },
      };
    }
    return {
      company,
      order,
      first,
      second,
      move,
      run,
      plant,
      check: (...moves: PreparedPlacement[]) => run((tx) => scheduleConflicts(tx, plant, moves)),
      conflict: [{ jobOrderId: second, otherId: first, kind: 'PRECEDENCE' }],
    };
  }

  it('#86 clamps overlapping setup to the fence when the release is only ten minutes later', async () => {
    const { company, order, plant, run, move, second, first } = await fixture({ send: 1 });
    const saw = move(first, '08:00', '08:40').equipmentId;
    await run((tx) =>
      persistPlacement(tx, plant, { ...move(second, '09:30', '10:10', '09:00'), equipmentId: saw }),
    );
    const waits = await run((tx) =>
      operationWaits(tx, { companyId: company, plantId: plant }, order, at('08:00')),
    );
    expect(waits.get(2)).toBe(3600);
  });

  it('#86 measures saved waits on the receiving machine after send-ahead, working lead and overlapping setup', async () => {
    const { company, order, plant, run, move, second } = await fixture({
      send: 2,
      lead: 900,
      operationCycle: 1200,
      working: true,
    });
    const waits = (asOf = at('07:30')) =>
      run((tx) => operationWaits(tx, { companyId: company, plantId: plant }, order, asOf));
    expect((await waits()).get(2)).toBeUndefined();
    await run((tx) => persistPlacement(tx, plant, move(second, '09:10', '09:50', '09:00')));
    // Frozen cycle 600 s, not the operation's 1200 s. Two pieces at 08:20,
    // mill opens 08:30, release 08:45. Setup could start at 08:35.
    expect(await waits()).toEqual(
      new Map([
        [1, 0],
        [2, 1500],
      ]),
    );
    expect((await waits(at('08:55'))).get(2)).toBe(300);
    expect((await waits(new Date('2027-01-01T00:00Z'))).get(2)).toBeUndefined();
  });

  it('uses frozen send-ahead rates when the predecessor placement stays unchanged', async () => {
    const { check, move, first, second } = await fixture({ send: 3 });
    const same = move(first, '08:00', '08:40');
    const faster = { ...same, rates: { ...same.rates, planningFactor: 2 } };
    expect(await check(faster, move(second, '08:20', '09:20'))).toContainEqual({
      kind: 'PRECEDENCE',
      jobOrderId: second,
      otherId: first,
    });
  });
  it('keeps the sixth decimal when send-ahead exceeds one large cycle by a millionth', async () => {
    const { check, run, first, second, move, conflict } = await fixture({
      send: '100000000000.000001',
      quantity: 200000000000,
    });
    await run(async (tx) => {
      await sql`update planning.job_order set pieces_per_cycle=100000000000,
        cycle_time_entry_value=1200,cycle_time_s=1200 where id=${first}`.execute(tx);
    });
    expect(await check(move(second, '08:30', '09:30'))).toEqual(conflict);
    expect(await check(move(second, '08:40', '09:40'))).toEqual([]);
  });
  it('requires review for a setup before the database clock', async () => {
    const { check, move, first } = await fixture();
    const past = {
      ...move(first, '08:00', '08:40'),
      setupStartAt: new Date('2000-01-01T00:00:00Z'),
    };
    expect(await check(past)).toContainEqual({ jobOrderId: first, otherId: null, kind: 'PAST' });
  });

  it('reports one new overlap when the pair moves together to another machine', async () => {
    const { check, move, run, first, second, plant } = await fixture();
    const a = move(first, '08:00', '08:40');
    const b = move(second, '08:30', '09:10');
    await run((tx) => persistPlacement(tx, plant, { ...b, equipmentId: a.equipmentId }));
    const conflicts = await check({ ...a, equipmentId: b.equipmentId }, b);
    expect(conflicts.filter((c) => c.kind === 'OVERLAP')).toHaveLength(1);
  });

  it('refuses more than 200 conflicts instead of returning a partial review', async () => {
    const { check, move, run, first } = await fixture();
    await run((tx) =>
      sql`insert into planning.job_order(scope_id,production_order_operation_id,quantity,
      equipment_id,setup_start_at,run_start_at,end_at,cycle_time_entry_value,cycle_time_entry_unit,
      cycle_time_s,pieces_per_cycle,cycles_per_piece,retool_time_s,fixed_time_s,planning_factor,planned_run_s)
      select scope_id,production_order_operation_id,quantity,equipment_id,setup_start_at,run_start_at,end_at,
      cycle_time_entry_value,cycle_time_entry_unit,cycle_time_s,pieces_per_cycle,cycles_per_piece,retool_time_s,
      fixed_time_s,planning_factor,planned_run_s from planning.job_order cross join generate_series(1,201)
      where id=${first}`.execute(tx),
    );
    await run((tx) =>
      sql`update planning.job_order set setup_start_at=setup_start_at+interval '2 hours',
      run_start_at=run_start_at+interval '2 hours',end_at=end_at+interval '2 hours' where id=${first}`.execute(
        tx,
      ),
    );
    await expect(check(move(first, '08:00', '08:40'))).rejects.toMatchObject({
      code: 'planning.too_many_conflicts',
    });
  });

  it('uses the successor lead and lets setup overlap it by default', async () => {
    const { check, move, second, conflict } = await fixture({ previousLead: 3600, lead: 600 });
    expect(await check(move(second, '08:50', '09:30', '08:40'))).toEqual([]);
    expect(await check(move(second, '08:49', '09:29', '08:39'))).toEqual(conflict);
  });

  it('bounds setup when retool cannot overlap lead time', async () => {
    const { check, move, second, conflict } = await fixture({ lead: 600, overlap: false });
    expect(await check(move(second, '08:50', '09:30', '08:40'))).toEqual(conflict);
  });

  it('counts working lead on the successor calendar after send-ahead on the predecessor', async () => {
    const { check, move, second, conflict } = await fixture({ send: 2, lead: 600, working: true });
    expect(await check(move(second, '08:39', '09:19'))).toEqual(conflict);
    expect(await check(move(second, '08:40', '09:20'))).toEqual([]);
  });

  it('E06-S10 excludes a machine closure from working lead on an override calendar', async () => {
    const { check, move, second, conflict, plant, run } = await fixture({
      send: 2,
      lead: 600,
      working: true,
    });
    const early = move(second, '08:40', '09:20');
    await run((tx) =>
      sql`with closure as (
      insert into core.calendar_deviation(scope_id,kind,starts_local,ends_local,applies_to_all,reason)
      values (${plant},'nonWorking','2030-01-07 08:30','2030-01-07 08:35',false,'Service')
      returning id
    ) insert into core.calendar_deviation_equipment(scope_id,deviation_id,equipment_id)
      select ${plant},id,${early.equipmentId} from closure`.execute(tx),
    );
    expect(await check(early)).toEqual(conflict);
    expect(await check(move(second, '08:45', '09:25'))).toEqual([]);
  });

  it('uses the moved predecessor for send-ahead and the last piece plus one successor cycle', async () => {
    const { check, move, first, second, conflict } = await fixture({ send: 2 });
    const later = move(first, '08:20', '09:00');
    expect(await check(later, move(second, '08:39', '09:19'))).toEqual(conflict);
    expect(await check(move(second, '08:40', '09:20'), later)).toEqual([]);
    const short = move(second, '08:59', '09:09');
    // Four pieces in one cycle on the next machine.
    short.rates.piecesPerCycle = '4';
    expect(await check(later, short)).toEqual(conflict);
    expect(
      await check(later, {
        ...short,
        setupStartAt: at('09:00'),
        runStartAt: at('09:00'),
        endAt: at('09:10'),
      }),
    ).toEqual([]);
  });

  it('checks a stationary successor when only its predecessor moves', async () => {
    const { check, move, first, second, run, plant } = await fixture();
    await run((tx) => persistPlacement(tx, plant, move(second, '08:45', '09:25')));
    expect(await check(move(first, '08:10', '08:50'))).toEqual([
      { jobOrderId: first, otherId: second, kind: 'PRECEDENCE' },
    ]);
  });

  it('counts completed pieces across split jobs and identifies the row releasing the successor', async () => {
    const { check, move, first, second, run } = await fixture({ send: 5 });
    const split = randomUUID();
    await run((tx) =>
      sql`insert into planning.job_order(id,scope_id,production_order_operation_id,quantity,
      equipment_id,setup_start_at,run_start_at,end_at,cycle_time_s,pieces_per_cycle,cycles_per_piece,
      retool_time_s,fixed_time_s,planning_factor,planned_run_s,cycle_time_entry_value,cycle_time_entry_unit)
      select ${split},scope_id,production_order_operation_id,4,equipment_id,end_at,end_at,${at('09:20')},
        cycle_time_s,pieces_per_cycle,cycles_per_piece,retool_time_s,fixed_time_s,planning_factor,planned_run_s,cycle_time_entry_value,cycle_time_entry_unit
      from planning.job_order where id=${first}`.execute(tx),
    );
    expect(await check(move(second, '08:49', '09:29'))).toEqual([
      { jobOrderId: second, otherId: split, kind: 'PRECEDENCE' },
    ]);
    expect(await check(move(second, '08:50', '09:30'))).toEqual([]);
  });
});
