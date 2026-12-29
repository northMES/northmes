-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.job_order (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  production_order_operation_id uuid not null,
  foreign key (production_order_operation_id, scope_id) references planning.production_order_operation (id, scope_id),
  quantity numeric(18,6) not null check (quantity >= 0 and quantity <> 'NaN'),
  status text not null default 'planned' check (status in ('planned','active','paused','finished','cancelled')),
  equipment_id uuid,
  setup_start_at timestamptz,
  run_start_at timestamptz,
  end_at timestamptz,
  -- Only release creates jobs so far. Placement adds the machine scope check and frozen rates.
  constraint job_order_unplaced check (equipment_id is null and setup_start_at is null and run_start_at is null and end_at is null)
);
create index job_order_operation_idx on planning.job_order (production_order_operation_id);
create index job_order_scope_id_idx on planning.job_order (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.job_order_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.job_order
  for each row execute function planning.job_order_bump_version();

alter table planning.job_order enable row level security;
create policy scope_select on planning.job_order for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.job_order for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.job_order for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.job_order for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert on planning.job_order to nm_app;
revoke delete, truncate on planning.job_order from nm_app;

-- Only recorded operation data belongs on a released job. Never join today's routing.
create view planning.job_order_detail with (security_invoker = true) as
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
           jsonb_build_object('value',op.lead_time_entry_value,'unit',op.lead_time_entry_unit) end as lead_time_entry
    from planning.job_order job
    join planning.production_order_operation op on op.id=job.production_order_operation_id
      and op.scope_id=job.scope_id;
grant select on planning.job_order_detail to nm_app;
