-- migration: expand
-- Retain the chosen ID even when core removes the operation assignment.
alter table planning.job_order add column tool_id uuid check (tool_id is null or equipment_id is not null);
alter table planning.draft_change add column tool_id uuid;
grant update (tool_id) on planning.job_order to nm_app;

create or replace function planning.job_order_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  if (new.production_order_operation_id, new.quantity, new.status, new.equipment_id, new.tool_id,
      new.setup_start_at, new.run_start_at, new.end_at, new.cycle_time_s,
      new.cycle_time_entry_value, new.cycle_time_entry_unit, new.pieces_per_cycle,
      new.cycles_per_piece, new.retool_time_s, new.fixed_time_s, new.planning_factor, new.planned_run_s)
     is distinct from
     (old.production_order_operation_id, old.quantity, old.status, old.equipment_id, old.tool_id,
      old.setup_start_at, old.run_start_at, old.end_at, old.cycle_time_s,
      old.cycle_time_entry_value, old.cycle_time_entry_unit, old.pieces_per_cycle,
      old.cycles_per_piece, old.retool_time_s, old.fixed_time_s, old.planning_factor, old.planned_run_s)
  then
    new.planning_version := new.version;
  else
    new.planning_version := coalesce(old.planning_version, old.version);
  end if;
  return new;
end;
$$;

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
           'idealSecondsPerPiece', job.ideal_seconds_per_piece) end as frozen_rates, job.tool_id
    from planning.job_order job
    join planning.production_order_operation op on op.id=job.production_order_operation_id
      and op.scope_id=job.scope_id;
