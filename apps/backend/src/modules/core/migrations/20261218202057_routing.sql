-- migration: expand
-- Carry the article's edit scope only for its existing composite key. Assignment
-- changes must not move the routing out of the company.
create table core.routing (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  article_id uuid not null unique,
  article_edit_scope_id uuid not null,
  foreign key (article_id, scope_id, article_edit_scope_id)
    references core.article (id, scope_id, edit_scope_id) on update cascade,
  unique (id, scope_id)
);
create index routing_scope_id_idx on core.routing (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.routing_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.routing
  for each row execute function core.routing_bump_version();

alter table core.routing enable row level security;
create policy scope_select on core.routing for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.routing for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.routing for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.routing for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update, delete on core.routing to nm_app;
