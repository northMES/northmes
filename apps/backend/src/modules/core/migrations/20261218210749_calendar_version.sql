-- migration: expand
-- Monday of the first week, including a confirmed midweek start (ADR 0025).
create table core.calendar_version (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  calendar_id uuid not null,
  effective_from date not null,
  cycle_anchor date generated always as (effective_from - (extract(isodow from effective_from)::int - 1)) stored,
  cycle_weeks integer not null check (cycle_weeks between 1 and 53),
  week_rule text not null check (week_rule = 'anchored' or (week_rule = 'isoParity' and cycle_weeks = 2)),
  created_xid xid8 not null default pg_current_xact_id(),
  foreign key (scope_id, calendar_id) references core.calendar (scope_id, id),
  unique (scope_id, id),
  unique (calendar_id, effective_from)
);
create index calendar_version_scope_id_idx on core.calendar_version (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.calendar_version_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.calendar_version
  for each row execute function core.calendar_version_bump_version();

alter table core.calendar_version enable row level security;
create policy scope_select on core.calendar_version for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.calendar_version for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.calendar_version for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.calendar_version for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.calendar_version to nm_app;

create function core.calendar_frozen(plant_id uuid, starts date) returns boolean language sql stable as $$
  select starts <= timezone(time_zone, core.clock_now())::date from core.plant where id = plant_id
$$;

create function core.guard_calendar_version() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    -- Serialize concurrent first versions. Only the initial active pattern can start in the past.
    perform 1 from core.calendar where id = new.calendar_id and scope_id = new.scope_id for update;
    if not found or core.calendar_frozen(new.scope_id, new.effective_from) is null then
      raise exception 'Calendar is unavailable';
    end if;
    if core.calendar_frozen(new.scope_id, new.effective_from) and exists (
      select 1 from core.calendar_version
      where calendar_id = new.calendar_id and core.calendar_frozen(scope_id, effective_from)
    ) then
      raise exception 'Calendar version is frozen';
    end if;
    new.created_xid := pg_current_xact_id();
    return new;
  end if;
  if core.calendar_frozen(old.scope_id, old.effective_from) is not false then
    raise exception 'Calendar version is frozen';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if (new.scope_id, new.calendar_id, new.id, new.created_xid)
      is distinct from (old.scope_id, old.calendar_id, old.id, old.created_xid)
      or core.calendar_frozen(new.scope_id, new.effective_from) is not false then
    raise exception 'Cannot move a calendar version to another calendar or into effect';
  end if;
  return new;
end;
$$;
create trigger guard_calendar_version before insert or update or delete on core.calendar_version
  for each row execute function core.guard_calendar_version();
