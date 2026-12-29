-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.schedule_commit (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  actor_id uuid not null,
  revision bigint not null,
  unique(scope_id,revision),
  committed_at timestamptz not null default now(),
  source text not null,
  job_order_ids uuid[] not null,
  conflicts jsonb not null,
  reason text check (length(btrim(reason)) between 3 and 500),
  check (conflicts = '[]'::jsonb or reason is not null)
);
create index schedule_commit_scope_id_idx on planning.schedule_commit (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.schedule_commit_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.schedule_commit
  for each row execute function planning.schedule_commit_bump_version();

alter table planning.schedule_commit enable row level security;
create policy scope_select on planning.schedule_commit for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.schedule_commit for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.schedule_commit for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.schedule_commit for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert on planning.schedule_commit to nm_app;
