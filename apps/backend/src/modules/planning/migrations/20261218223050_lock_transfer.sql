-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.lock_transfer (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  production_order_id uuid not null,
  previous_holder_id uuid not null,
  actor_id uuid not null check(actor_id <> previous_holder_id),
  transferred_at timestamptz not null default now(),
  reason text not null check(length(btrim(reason)) between 3 and 500)
);
create index lock_transfer_scope_id_idx on planning.lock_transfer (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.lock_transfer_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.lock_transfer
  for each row execute function planning.lock_transfer_bump_version();

alter table planning.lock_transfer enable row level security;
create policy scope_select on planning.lock_transfer for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.lock_transfer for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.lock_transfer for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.lock_transfer for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert on planning.lock_transfer to nm_app;
