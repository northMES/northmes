-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.soft_lock (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  production_order_id uuid not null unique,
  foreign key(production_order_id,scope_id) references planning.production_order(id,scope_id),
  draft_id uuid not null,
  holder_user_id uuid not null,
  foreign key(draft_id,scope_id,holder_user_id) references planning.draft(id,scope_id,owner_user_id),
  taken_at timestamptz not null default now(),
  expires_at timestamptz not null check(expires_at > taken_at)
);
create index soft_lock_scope_id_idx on planning.soft_lock (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.soft_lock_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.soft_lock
  for each row execute function planning.soft_lock_bump_version();

alter table planning.soft_lock enable row level security;
create policy scope_select on planning.soft_lock for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.soft_lock for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.soft_lock for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.soft_lock for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on planning.soft_lock to nm_app;
