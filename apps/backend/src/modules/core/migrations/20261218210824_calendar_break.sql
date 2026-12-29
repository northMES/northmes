-- migration: expand
-- Keep version_id in the key so the same freeze guard covers both child tables.
create table core.calendar_break (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  version_id uuid not null,
  shift_id uuid not null,
  position integer not null,
  start_time time not null check (start_time < time '24:00'),
  end_time time not null check (end_time < time '24:00' and end_time <> start_time),
  foreign key (scope_id, version_id, shift_id) references core.calendar_shift (scope_id, version_id, id),
  unique (shift_id, position)
);
create index calendar_break_scope_id_idx on core.calendar_break (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.calendar_break_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.calendar_break
  for each row execute function core.calendar_break_bump_version();

alter table core.calendar_break enable row level security;
create policy scope_select on core.calendar_break for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.calendar_break for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.calendar_break for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.calendar_break for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.calendar_break to nm_app;
create trigger guard_calendar_pattern before insert or update or delete on core.calendar_break
  for each row execute function core.guard_calendar_pattern();
