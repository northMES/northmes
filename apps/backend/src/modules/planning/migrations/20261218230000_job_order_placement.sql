-- migration: expand
-- Keep the resolved rates with the placement. Editing a routing must not change
-- the time per piece of a job already on the board (ADR 0027).
alter table planning.job_order
  drop constraint job_order_unplaced,
  add foreign key (equipment_id, scope_id) references core.equipment (id, scope_id),
  add column cycle_time_s double precision check (cycle_time_s > 0 and cycle_time_s < 'Infinity'),
  add column cycle_time_entry_value double precision check (cycle_time_entry_value > 0 and cycle_time_entry_value < 'Infinity'),
  add column cycle_time_entry_unit text check (cycle_time_entry_unit in ('SECOND','MINUTE','PIECES_PER_HOUR','PIECES_PER_MINUTE')),
  add column pieces_per_cycle numeric(18,6) check (pieces_per_cycle > 0 and pieces_per_cycle <> 'NaN'),
  add column cycles_per_piece numeric(18,6) check (cycles_per_piece > 0 and cycles_per_piece <> 'NaN'),
  add column retool_time_s double precision check (retool_time_s >= 0 and retool_time_s < 'Infinity'),
  add column fixed_time_s double precision check (fixed_time_s >= 0 and fixed_time_s < 'Infinity'),
  add column planning_factor double precision check (planning_factor > 0 and planning_factor <= 2),
  add column planned_setup_s double precision generated always as (retool_time_s + fixed_time_s) stored,
  add column planned_run_s integer check (planned_run_s >= 0),
  add column ideal_seconds_per_piece double precision generated always as
    (cycle_time_s * cycles_per_piece / pieces_per_cycle) stored,
  add constraint job_order_placement check (
    num_nonnulls(equipment_id, setup_start_at, run_start_at, end_at, cycle_time_s, pieces_per_cycle,
                 cycle_time_entry_value, cycle_time_entry_unit, cycles_per_piece,
                 retool_time_s, fixed_time_s, planning_factor, planned_run_s) in (0,13)
    and (equipment_id is null or (setup_start_at <= run_start_at and run_start_at <= end_at))
  );

grant update (equipment_id, setup_start_at, run_start_at, end_at, cycle_time_s, pieces_per_cycle,
              cycle_time_entry_value, cycle_time_entry_unit,
              cycles_per_piece, retool_time_s, fixed_time_s, planning_factor, planned_run_s)
  on planning.job_order to nm_app;
