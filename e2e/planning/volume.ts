// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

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
