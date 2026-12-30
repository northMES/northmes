-- migration: contract
create table core.calendar_deviation_equipment (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  deviation_id uuid not null,
  equipment_id uuid not null,
  applies_to_all boolean not null default false check (not applies_to_all),
  foreign key (deviation_id, scope_id, applies_to_all)
    references core.calendar_deviation (id, scope_id, applies_to_all) on delete cascade,
  foreign key (equipment_id, scope_id) references core.equipment (id, scope_id),
  unique (deviation_id, equipment_id)
);
create index calendar_deviation_equipment_scope_id_idx on core.calendar_deviation_equipment (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.calendar_deviation_equipment_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.calendar_deviation_equipment
  for each row execute function core.calendar_deviation_equipment_bump_version();

alter table core.calendar_deviation_equipment enable row level security;
create policy scope_select on core.calendar_deviation_equipment for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.calendar_deviation_equipment for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.calendar_deviation_equipment for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.calendar_deviation_equipment for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert on core.calendar_deviation_equipment to nm_app;
