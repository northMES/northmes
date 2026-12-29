-- migration: expand
-- The plant directory is read before scope resolution. Only the two clock columns and
-- revision are writable, and the trigger checks the write scope (ADR 0066).
alter table core.plant
  add column time_zone text,
  add column production_day_start time check (production_day_start < time '24:00'),
  add column calendar_revision integer not null default 0,
  add check ((time_zone is null) = (production_day_start is null));

grant update (time_zone, production_day_start, calendar_revision) on core.plant to nm_app;
create function core.guard_plant_clock() returns trigger language plpgsql as $$
begin
  if current_user = 'nm_app' and not coalesce(old.id = any (
    nullif(current_setting('northmes.write_scopes', true), '')::uuid[]), false) then
    raise insufficient_privilege;
  end if;
  if old.time_zone is not null and (new.time_zone, new.production_day_start)
      is distinct from (old.time_zone, old.production_day_start) then
    raise exception 'Plant clock is frozen';
  end if;
  return new;
end;
$$;
create trigger guard_plant_clock before update of time_zone, production_day_start, calendar_revision
  on core.plant for each row execute function core.guard_plant_clock();

-- Tests replace this function as the module owner. The application cannot set the clock.
create function core.clock_now() returns timestamptz language sql stable as $$ select now() $$;

create table core.calendar (
  id uuid primary key default uuidv7(),
  scope_id uuid not null references core.plant (id),
  version integer not null default 1,
  name text not null check (length(name) between 1 and 80),
  is_default boolean not null,
  unique (scope_id, id),
  unique (scope_id, name)
);
create unique index calendar_default on core.calendar (scope_id) where is_default;
alter table core.equipment add column calendar_id uuid,
  add foreign key (scope_id, calendar_id) references core.calendar (scope_id, id);
create index calendar_scope_id_idx on core.calendar (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.calendar_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.calendar
  for each row execute function core.calendar_bump_version();

alter table core.calendar enable row level security;
create policy scope_select on core.calendar for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.calendar for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.calendar for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.calendar for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.calendar to nm_app;
