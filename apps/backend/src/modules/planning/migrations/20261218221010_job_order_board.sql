-- migration: expand
-- Skip completed history when loading a recent chunk. Unplaced jobs have no end.
create index job_order_board_end_idx on planning.job_order (scope_id, end_at, setup_start_at)
  where end_at is not null;

-- Keep the placement and release fields in one scoped read for both time chunks and lists.
create or replace view planning.job_order_detail with (security_invoker = true) as
  select job.id, job.scope_id, job.version, job.production_order_operation_id,
         job.quantity, job.equipment_id, job.status, op.production_order_id,
         op.source_operation_id, op.source_operation_version, op.sequence,
         op.display_number, op.name, op.cycle_time_s, op.status as operation_status,
         jsonb_build_object('value',op.cycle_time_entry_value,'unit',op.cycle_time_entry_unit) as cycle_time_entry,
         case when op.retool_time_entry_value is not null then
           jsonb_build_object('value',op.retool_time_entry_value,'unit',op.retool_time_entry_unit) end as retool_time_entry,
         case when op.fixed_time_entry_value is not null then
           jsonb_build_object('value',op.fixed_time_entry_value,'unit',op.fixed_time_entry_unit) end as fixed_time_entry,
         case when op.lead_time_entry_value is not null then
           jsonb_build_object('value',op.lead_time_entry_value,'unit',op.lead_time_entry_unit) end as lead_time_entry,
         job.setup_start_at, job.run_start_at, job.end_at
    from planning.job_order job
    join planning.production_order_operation op on op.id=job.production_order_operation_id
      and op.scope_id=job.scope_id;
