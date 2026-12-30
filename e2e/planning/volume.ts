// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

export const workloadSql = `
  with grp as (
    insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
      select company_id,id,span,'G','Saws','palette-1','set' from core.scope
      where id=(select scope_id from planning.production_order where number='DEV-1001')
      returning id,scope_id,scope_span,company_id
  ) insert into core.equipment(company_id,scope_id,scope_span,code,name,equipment_group_id)
      select company_id,scope_id,scope_span,'M'||lpad(n::text,3,'0'),'Saw '||n,id from grp,generate_series(1,501) n;
`;

// The seed already created operation 10. Release all 101 through the ordinary command.
export const longRoutingSql = `
  insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
    select r.scope_id,r.id,n*10,'Assembly',60,'SECOND'
    from core.routing r join core.article a on a.id=r.article_id
    cross join generate_series(2,101) n where a.code='BR-140';
`;

// Fill Plant A to the board limit and add an unreleased order outside that limit.
export const volumeSql = `
  insert into planning.production_order(scope_id, article_id, number, quantity)
    select scope_id, article_id, 'VOL-' || lpad(n::text,4,'0'), 1
    from planning.production_order p cross join lateral generate_series(1,1250-(
      select count(*) from planning.production_order where scope_id=p.scope_id
    )) n where number='DEV-1001';
  update planning.production_order set status='released'
    where scope_id=(select scope_id from planning.production_order where number='DEV-1001');
  with ops as (
    insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
      name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
      cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
      send_ahead_quantity)
    select scope_id,id,n,number || '.' || n*10,'Saw',uuidv7(),1,quantity,90,90,'SECOND',0,60,0,1,1,0
    from planning.production_order cross join generate_series(1,4) n
    where scope_id=(select scope_id from planning.production_order where number='DEV-1001')
    returning id,scope_id,quantity
  ) insert into planning.job_order(scope_id,production_order_operation_id,quantity)
    select scope_id,id,quantity from ops;
  insert into planning.production_order(scope_id, article_id, number, quantity)
    select scope_id, article_id, 'VOL-PENDING', 1 from planning.production_order where number='DEV-1001';
`;

// One job per released order. Spread the distant jobs across weeks so that
// filtering to one of them also opens a small time chunk (ADR 0089).
export const quietWeekSql = `
  with grp as (
    insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
      select company_id,id,span,'G','Saws','palette-1','set' from core.scope
      where id=(select scope_id from planning.production_order where number='DEV-1001')
      returning id,scope_id,scope_span,company_id
  ) insert into core.equipment(company_id,scope_id,scope_span,code,name,equipment_group_id)
      select company_id,scope_id,scope_span,'S','Saw',id from grp;
  with orders as (
    insert into planning.production_order(scope_id,article_id,number,status,quantity)
      select scope_id,article_id,
        case n when -1 then 'WAIT' when 0 then 'HERE' else 'FAR-' || lpad(n::text,4,'0') end,
        'released',1
      from planning.production_order cross join generate_series(-1,1250) n where number='DEV-1001'
      returning id,scope_id,number
  ), ops as (
    insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
      name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
      cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
      send_ahead_quantity)
      select scope_id,id,1,number || '.10','Saw',uuidv7(),1,1,14400,14400,'SECOND',0,0,0,1,1,0
      from orders returning id,scope_id
  ) insert into planning.job_order(scope_id,production_order_operation_id,quantity)
      select scope_id,id,1 from ops;
  with slots as (
    select op.id,e.id as machine,
      case when p.number='HERE' then timestamptz '2030-01-07T08:00Z'
        else timestamptz '2030-07-01T08:00Z' + (right(p.number,4)::int-1)*interval '8 hours'
      end as start_at
    from planning.production_order_operation op
    join planning.production_order p on p.id=op.production_order_id
    join core.equipment e on e.scope_id=op.scope_id and e.code='S'
    where p.number='HERE' or p.number like 'FAR-%'
  ) update planning.job_order set equipment_id=machine,setup_start_at=start_at,run_start_at=start_at,
      end_at=start_at+interval '4 hours',cycle_time_s=14400,pieces_per_cycle=1,
      cycle_time_entry_value=14400,cycle_time_entry_unit='SECOND',cycles_per_piece=1,
      retool_time_s=0,fixed_time_s=0,planning_factor=1,planned_run_s=14400
    from slots where production_order_operation_id=slots.id;
`;
