-- migration: expand
create table core.calendar_deviation (
  id uuid primary key default uuidv7(),
  scope_id uuid not null references core.plant (id),
  version integer not null default 1,
  kind text not null check (kind in ('nonWorking', 'overtime')),
  starts_local timestamp not null,
  ends_local timestamp not null,
  applies_to_all boolean not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  check (starts_local < ends_local),
  check (starts_local = date_trunc('minute', starts_local)),
  check (ends_local = date_trunc('minute', ends_local)),
  unique (id, scope_id, applies_to_all)
);
create index calendar_deviation_scope_id_idx on core.calendar_deviation (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.calendar_deviation_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.calendar_deviation
  for each row execute function core.calendar_deviation_bump_version();

alter table core.calendar_deviation enable row level security;
create policy scope_select on core.calendar_deviation for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.calendar_deviation for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.calendar_deviation for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.calendar_deviation for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, delete on core.calendar_deviation to nm_app;
