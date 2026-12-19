-- migration: expand
-- Times are wall-clock values. An earlier end belongs to the next date.
create table core.calendar_shift (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  version_id uuid not null,
  week_index integer not null check (week_index between 0 and 52),
  iso_weekday integer not null check (iso_weekday between 1 and 7),
  position integer not null,
  label text,
  start_time time not null check (start_time < time '24:00'),
  end_time time not null check (end_time < time '24:00' and end_time <> start_time),
  foreign key (scope_id, version_id) references core.calendar_version (scope_id, id),
  unique (scope_id, version_id, id),
  unique (version_id, week_index, position)
);
create index calendar_shift_scope_id_idx on core.calendar_shift (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.calendar_shift_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.calendar_shift
  for each row execute function core.calendar_shift_bump_version();

alter table core.calendar_shift enable row level security;
create policy scope_select on core.calendar_shift for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.calendar_shift for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.calendar_shift for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.calendar_shift for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.calendar_shift to nm_app;

-- A first version can take effect immediately. Only its creating transaction
-- may insert its pattern. A child cannot escape the guard by changing parent.
create function core.guard_calendar_pattern() returns trigger language plpgsql as $$
declare
  parent_id uuid;
  parent core.calendar_version%rowtype;
begin
  if tg_op = 'UPDATE' and old.version_id <> new.version_id then
    raise exception 'Cannot move a calendar pattern';
  end if;
  parent_id := case when tg_op = 'DELETE' then old.version_id else new.version_id end;
  select * into strict parent from core.calendar_version where id = parent_id for update;
  if core.calendar_frozen(parent.scope_id, parent.effective_from) is not false
     and not (tg_op = 'INSERT' and parent.created_xid = pg_current_xact_id()) then
    raise exception 'Calendar version is frozen';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_calendar_pattern before insert or update or delete on core.calendar_shift
  for each row execute function core.guard_calendar_pattern();
