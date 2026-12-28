-- migration: expand
-- Written by pnpm gen:migration. Add the table's own columns after version, and keep the four
-- policies, one per command, as they are (ADR 0008).
create table planning.draft (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  owner_user_id uuid not null,
  unique(scope_id,owner_user_id),
  unique(id,scope_id,owner_user_id)
);
create index draft_scope_id_idx on planning.draft (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.draft_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.draft
  for each row execute function planning.draft_bump_version();

alter table planning.draft enable row level security;
create policy own_draft on planning.draft as restrictive for all to nm_app
  using (owner_user_id = (select nullif(current_setting('northmes.user_id',true),''))::uuid);
create policy scope_select on planning.draft for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.draft for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.draft for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.draft for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on planning.draft to nm_app;
