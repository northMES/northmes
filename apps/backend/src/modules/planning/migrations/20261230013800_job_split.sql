-- migration: expand
grant update (quantity) on planning.job_order to nm_app;
-- Keep the original operation number on the released job. The plant lock
-- serializes allocation of subsequent numbers, including splits of splits.
alter table planning.job_order add column split_number integer check (split_number >= 2);
create unique index job_order_split_number_idx on planning.job_order
  (production_order_operation_id,split_number) where split_number is not null;

create or replace view planning.job_order_detail with (security_invoker = true) as
  select job.id, job.scope_id, job.version, job.production_order_operation_id,
         job.quantity, job.equipment_id, job.status, op.production_order_id,
         op.source_operation_id, op.source_operation_version, op.sequence,
         op.display_number || coalesce('.' || job.split_number,'') as display_number,
         op.name, op.cycle_time_s, op.status as operation_status,
         jsonb_build_object('value',op.cycle_time_entry_value,'unit',op.cycle_time_entry_unit) as cycle_time_entry,
         case when op.retool_time_entry_value is not null then
           jsonb_build_object('value',op.retool_time_entry_value,'unit',op.retool_time_entry_unit) end as retool_time_entry,
         case when op.fixed_time_entry_value is not null then
           jsonb_build_object('value',op.fixed_time_entry_value,'unit',op.fixed_time_entry_unit) end as fixed_time_entry,
         case when op.lead_time_entry_value is not null then
           jsonb_build_object('value',op.lead_time_entry_value,'unit',op.lead_time_entry_unit) end as lead_time_entry,
         job.setup_start_at, job.run_start_at, job.end_at,
         job.planned_setup_s, job.planned_run_s,
         case when job.equipment_id is not null then jsonb_build_object(
           'cycleTimeEntry', jsonb_build_object('value',job.cycle_time_entry_value,'unit',job.cycle_time_entry_unit),
           'cycleSeconds', job.cycle_time_s, 'piecesPerCycle', job.pieces_per_cycle::text,
           'cyclesPerPiece', job.cycles_per_piece::text, 'retoolSeconds', job.retool_time_s,
           'fixedSeconds', job.fixed_time_s, 'planningFactor', job.planning_factor,
           'idealSecondsPerPiece', job.ideal_seconds_per_piece) end as frozen_rates
    from planning.job_order job
    join planning.production_order_operation op on op.id=job.production_order_operation_id
      and op.scope_id=job.scope_id;
