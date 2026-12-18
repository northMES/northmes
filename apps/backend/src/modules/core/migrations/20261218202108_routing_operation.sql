-- migration: expand
-- Retain the entered pair. Even direct imports derive canonical seconds without rounding.
create table core.routing_operation (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  routing_id uuid not null,
  foreign key (routing_id, scope_id) references core.routing (id, scope_id),
  operation_number integer not null check (operation_number > 0),
  unique (routing_id, operation_number),
  name text not null check (length(btrim(name)) between 1 and 200),
  cycle_time_entry_value double precision not null
    check (cycle_time_entry_value > 0 and cycle_time_entry_value < 'Infinity'),
  cycle_time_entry_unit text not null
    check (cycle_time_entry_unit in ('SECOND', 'MINUTE', 'PIECES_PER_HOUR', 'PIECES_PER_MINUTE')),
  cycle_time_s double precision generated always as (
    case cycle_time_entry_unit
      when 'SECOND' then cycle_time_entry_value
      when 'MINUTE' then cycle_time_entry_value * 60
      when 'PIECES_PER_HOUR' then 3600 / cycle_time_entry_value
      when 'PIECES_PER_MINUTE' then 60 / cycle_time_entry_value
    end
  ) stored,
  retool_time_entry_value double precision check (retool_time_entry_value between 0 and 1e300),
  retool_time_entry_unit text check (retool_time_entry_unit in ('SECOND','MINUTE','HOUR')),
  check ((retool_time_entry_value is null) = (retool_time_entry_unit is null)),
  retool_time_s double precision generated always as (
    coalesce(retool_time_entry_value, 0) * case retool_time_entry_unit when 'HOUR' then 3600 when 'MINUTE' then 60 else 1 end
  ) stored,
  fixed_time_entry_value double precision check (fixed_time_entry_value between 0 and 1e300),
  fixed_time_entry_unit text check (fixed_time_entry_unit in ('SECOND','MINUTE','HOUR')),
  check ((fixed_time_entry_value is null) = (fixed_time_entry_unit is null)),
  fixed_time_s double precision generated always as (
    coalesce(fixed_time_entry_value, 0) * case fixed_time_entry_unit when 'HOUR' then 3600 when 'MINUTE' then 60 else 1 end
  ) stored,
  lead_time_entry_value double precision check (lead_time_entry_value between 0 and 1e300),
  lead_time_entry_unit text check (lead_time_entry_unit in ('SECOND','MINUTE','HOUR')),
  check ((lead_time_entry_value is null) = (lead_time_entry_unit is null)),
  lead_time_s double precision generated always as (
    coalesce(lead_time_entry_value, 0) * case lead_time_entry_unit when 'HOUR' then 3600 when 'MINUTE' then 60 else 1 end
  ) stored,
  oee_target_ratio double precision check (oee_target_ratio > 0 and oee_target_ratio <= 1),
  pieces_per_cycle numeric(18,6) not null default 1 check (pieces_per_cycle > 0 and pieces_per_cycle <> 'NaN'),
  cycles_per_piece numeric(18,6) not null default 1 check (cycles_per_piece > 0 and cycles_per_piece <> 'NaN'),
  send_ahead_quantity numeric(18,6) not null default 0 check (send_ahead_quantity >= 0 and send_ahead_quantity <> 'NaN'),
  do_not_update boolean not null default false
);
create index routing_operation_scope_id_idx on core.routing_operation (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.routing_operation_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.routing_operation
  for each row execute function core.routing_operation_bump_version();

alter table core.routing_operation enable row level security;
create policy scope_select on core.routing_operation for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.routing_operation for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.routing_operation for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.routing_operation for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.routing_operation to nm_app;
