-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
alter table planning.production_order add constraint production_order_scope_key unique (id, scope_id);
create table planning.production_order_operation (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  production_order_id uuid not null,
  foreign key (production_order_id, scope_id) references planning.production_order (id, scope_id),
  unique (id, scope_id),
  sequence integer not null check (sequence > 0),
  unique (production_order_id, sequence),
  display_number text not null,
  name text not null,
  source_operation_id uuid not null,
  source_operation_version integer not null,
  quantity numeric(18,6) not null check (quantity >= 0 and quantity <> 'NaN'),
  cycle_time_s double precision not null,
  cycle_time_entry_value double precision not null,
  cycle_time_entry_unit text not null,
  retool_time_entry_value double precision,
  retool_time_entry_unit text,
  fixed_time_entry_value double precision,
  fixed_time_entry_unit text,
  lead_time_entry_value double precision,
  lead_time_entry_unit text,
  check ((retool_time_entry_value is null) = (retool_time_entry_unit is null)),
  check ((fixed_time_entry_value is null) = (fixed_time_entry_unit is null)),
  check ((lead_time_entry_value is null) = (lead_time_entry_unit is null)),
  retool_time_s double precision not null,
  fixed_time_s double precision not null,
  lead_time_s double precision not null,
  oee_target_ratio double precision,
  pieces_per_cycle numeric(18,6) not null,
  cycles_per_piece numeric(18,6) not null,
  send_ahead_quantity numeric(18,6) not null,
  status text not null default 'registered' check (status in ('registered','planned','active','paused','finished','cancelled'))
);
create index production_order_operation_scope_id_idx on planning.production_order_operation (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.production_order_operation_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.production_order_operation
  for each row execute function planning.production_order_operation_bump_version();

alter table planning.production_order_operation enable row level security;
create policy scope_select on planning.production_order_operation for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.production_order_operation for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.production_order_operation for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.production_order_operation for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

-- Keep the source, quantity and rates as they were at release.
grant select, insert, update (status) on planning.production_order_operation to nm_app;
revoke delete, truncate on planning.production_order_operation from nm_app;
