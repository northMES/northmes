-- migration: expand
-- Installation metadata, not scoped data. Only the trigger can change it.
create table core.config_revision (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);
insert into core.config_revision default values;
alter table core.config_revision enable row level security;
create policy revision_select on core.config_revision for select to nm_app using (true);
grant select on core.config_revision to nm_app;

create function core.bump_config_revision() returns trigger
  language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if tg_when = 'AFTER' then
    if not exists (select from changed_rows) then return null; end if;
  end if;
  update core.config_revision set revision = revision + 1;
  return null;
end;
$$;
revoke all on function core.bump_config_revision() from public;

-- A statement that touches no roles or assignments leaves the revision alone.
create trigger config_insert after insert on core.role
  referencing new table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_update after update on core.role
  referencing new table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_delete after delete on core.role
  referencing old table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_insert after insert on core.role_assignment
  referencing new table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_update after update on core.role_assignment
  referencing new table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_delete after delete on core.role_assignment
  referencing old table as changed_rows for each statement execute function core.bump_config_revision();

-- Each version holds the full set of overrides at this scope, never inherited values.
create table core.settings_change (
  id uuid primary key default uuidv7(),
  scope_id uuid not null references core.scope(id),
  module_id text not null,
  version integer not null check (version > 0),
  overrides jsonb not null check (jsonb_typeof(overrides) = 'object'),
  requires_company_keys text[] not null default '{}',
  actor_id uuid not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  changed_at timestamptz not null default statement_timestamp(),
  revision bigint not null,
  unique (scope_id, module_id, version)
);
create trigger bump_config before insert on core.settings_change
  for each statement execute function core.bump_config_revision();
-- The statement trigger already holds the revision lock. Check the latest
-- dependencies after taking it, including plants outside the request. This
-- trigger exposes neither sibling values nor the identity of a dependent plant.
create function core.stamp_settings_revision() returns trigger
  language plpgsql security definer set search_path = pg_catalog
as $$
declare
  company uuid;
begin
  select revision into new.revision from core.config_revision;
  select company_id into company from core.scope where id = new.scope_id;
  if new.scope_id = company then
    if exists (
      select from (
        select distinct on (s.scope_id) s.requires_company_keys
          from core.settings_change s join core.plant p on p.id=s.scope_id
         where p.company_id=company and s.module_id=new.module_id
         order by s.scope_id, s.version desc
      ) latest where not (new.overrides ?& latest.requires_company_keys)
    ) then
      raise exception 'Missing company value' using errcode='23514', constraint='settings_required_company_value';
    end if;
  elsif cardinality(new.requires_company_keys)>0 and not coalesce((
    select overrides ?& new.requires_company_keys from core.settings_change
     where scope_id=company and module_id=new.module_id order by version desc limit 1
  ),false) then
    raise exception 'Missing company value' using errcode='23514', constraint='settings_required_company_value';
  end if;
  return new;
end;
$$;
revoke all on function core.stamp_settings_revision() from public;
create trigger stamp_revision before insert on core.settings_change
  for each row execute function core.stamp_settings_revision();

alter table core.settings_change enable row level security;
create policy scope_select on core.settings_change for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.settings_change for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
grant select, insert on core.settings_change to nm_app;
