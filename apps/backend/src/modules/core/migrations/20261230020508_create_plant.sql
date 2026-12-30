-- migration: expand
-- Principal resolution reads the directory before it knows the user's scopes.
alter table core.plant enable row level security;
create policy principal_select on core.plant for select to nm_app using (true);
create policy scope_insert on core.plant for insert to nm_app
  with check (company_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[])
    and time_zone is not null and production_day_start is not null);
-- Keep guard_plant_clock's explicit refusal on an out-of-scope update.
-- The trigger checks old.id and the policy checks the resulting row.
create policy scope_update on core.plant for update to nm_app
  using (true)
  with check (id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
grant insert (id, company_id, name, slug, time_zone, production_day_start) on core.plant to nm_app;

create table core.onboarding (
  scope_id uuid primary key references core.scope(id),
  kind text not null check (kind in ('company','plant')),
  started_at timestamptz not null default now(),
  started_by uuid not null,
  completed_at timestamptz,
  completed_by uuid,
  version integer not null default 1
);
alter table core.onboarding enable row level security;
create policy scope_select on core.onboarding for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
-- The new node did not exist when the request got its scopes. Check its parent
-- without widening the transaction's scope sets.
create policy scope_insert on core.onboarding for insert to nm_app
  with check (kind = 'plant' and exists (
    select 1 from core.plant p where p.id = scope_id
      and p.company_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[])
  ));
grant select, insert (scope_id, kind, started_by) on core.onboarding to nm_app;
