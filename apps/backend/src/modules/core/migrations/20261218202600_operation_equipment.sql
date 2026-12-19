-- migration: expand
-- The plant owns the link. The operation must belong to its company and the
-- machine must cover the plant's scope, even on a direct SQL write (ADR 0009).
alter table core.routing_operation add constraint routing_operation_company_key unique (id, scope_id);
alter table core.equipment add constraint equipment_ref_key unique (id, company_id, scope_span);
create table core.operation_equipment (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  company_id uuid not null,
  scope_span int8range not null,
  ref_span int8range not null,
  routing_operation_id uuid not null,
  equipment_id uuid not null,
  foreign key (scope_id, company_id) references core.plant (id, company_id),
  foreign key (scope_id, company_id, scope_span) references core.scope (id, company_id, span) on update cascade,
  foreign key (routing_operation_id, company_id) references core.routing_operation (id, scope_id),
  foreign key (equipment_id, company_id, ref_span) references core.equipment (id, company_id, scope_span) on update cascade,
  check (scope_span <@ ref_span),
  unique (routing_operation_id, equipment_id),
  is_default boolean not null default false,
  cycle_time_entry_value double precision check (cycle_time_entry_value between 1e-300 and 1e300),
  cycle_time_entry_unit text check (cycle_time_entry_unit in ('SECOND','MINUTE','PIECES_PER_HOUR','PIECES_PER_MINUTE')),
  check ((cycle_time_entry_value is null) = (cycle_time_entry_unit is null)),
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
    retool_time_entry_value * case retool_time_entry_unit when 'HOUR' then 3600 when 'MINUTE' then 60 else 1 end
  ) stored,
  pieces_per_cycle numeric(18,6) check (pieces_per_cycle > 0 and pieces_per_cycle <> 'NaN'),
  cycles_per_piece numeric(18,6) check (cycles_per_piece > 0 and cycles_per_piece <> 'NaN'),
  do_not_update boolean not null default false
);
create unique index operation_equipment_default_idx
  on core.operation_equipment (scope_id, routing_operation_id) where is_default;
create index operation_equipment_scope_id_idx on core.operation_equipment (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.operation_equipment_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.operation_equipment
  for each row execute function core.operation_equipment_bump_version();

alter table core.operation_equipment enable row level security;
create policy scope_select on core.operation_equipment for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.operation_equipment for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.operation_equipment for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.operation_equipment for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.operation_equipment to nm_app;

-- Use the current code and name for paging and search without duplicating them
-- on the assignment. Both tables apply the caller's row policies.
create view core.active_operation_equipment with (security_invoker = true) as
  select link.*, machine.code, machine.name
    from core.operation_equipment link
    join core.equipment machine on machine.id = link.equipment_id
      and machine.scope_id = link.scope_id
   where machine.archived_at is null;
grant select on core.active_operation_equipment to nm_app;
