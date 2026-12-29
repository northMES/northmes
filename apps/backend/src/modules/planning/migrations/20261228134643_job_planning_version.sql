-- migration: expand
-- A null baseline uses the current version, including for jobs created before
-- this migration. Keep the ordinary version for optimistic writes (ADR 0029).
alter table planning.job_order add column planning_version integer;

create or replace function planning.job_order_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  if (new.production_order_operation_id, new.quantity, new.status, new.equipment_id,
      new.setup_start_at, new.run_start_at, new.end_at, new.cycle_time_s,
      new.cycle_time_entry_value, new.cycle_time_entry_unit, new.pieces_per_cycle,
      new.cycles_per_piece, new.retool_time_s, new.fixed_time_s, new.planning_factor, new.planned_run_s)
     is distinct from
     (old.production_order_operation_id, old.quantity, old.status, old.equipment_id,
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
