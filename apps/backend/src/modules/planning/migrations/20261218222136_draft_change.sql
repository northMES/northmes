-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.draft_change (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  owner_user_id uuid not null,
  draft_id uuid not null,
  foreign key (draft_id,scope_id,owner_user_id) references planning.draft(id,scope_id,owner_user_id),
  job_order_id uuid not null,
  unique(draft_id,job_order_id),
  production_order_id uuid not null,
  base_version integer not null check (base_version > 0),
  equipment_id uuid not null,
  planned_setup_s double precision not null check (planned_setup_s >= 0 and planned_setup_s < 'Infinity'),
  planned_run_s integer not null check (planned_run_s >= 0),
  setup_start_at timestamptz not null,
  run_start_at timestamptz not null,
  end_at timestamptz not null,
  check (setup_start_at <= run_start_at and run_start_at <= end_at)
);
create index draft_change_scope_id_idx on planning.draft_change (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.draft_change_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.draft_change
  for each row execute function planning.draft_change_bump_version();

alter table planning.draft_change enable row level security;
create policy own_change on planning.draft_change as restrictive for all to nm_app
  using (owner_user_id = (select nullif(current_setting('northmes.user_id',true),''))::uuid);
create policy scope_select on planning.draft_change for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.draft_change for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.draft_change for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.draft_change for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on planning.draft_change to nm_app;
