-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.plant_plan_state (
  id uuid primary key default uuidv7(),
  scope_id uuid not null unique,
  version integer not null default 1,
  revision bigint not null default 0
);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.plant_plan_state_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.plant_plan_state
  for each row execute function planning.plant_plan_state_bump_version();

alter table planning.plant_plan_state enable row level security;
create policy scope_select on planning.plant_plan_state for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.plant_plan_state for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.plant_plan_state for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.plant_plan_state for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update on planning.plant_plan_state to nm_app;
