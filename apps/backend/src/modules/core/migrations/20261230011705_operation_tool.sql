-- migration: expand
-- A plant can use a company tool or its own tool (ADR 0009).
alter table core.tool add constraint tool_ref_key unique (id, company_id, scope_span);
create table core.operation_tool (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  created_by uuid not null references auth."user" (id) on delete restrict,
  updated_by uuid not null references auth."user" (id) on delete restrict,
  company_id uuid not null,
  scope_span int8range not null,
  ref_span int8range not null,
  routing_operation_id uuid not null,
  tool_id uuid not null,
  archived_at timestamptz,
  pieces_per_cycle numeric(18,6) check (pieces_per_cycle > 0 and pieces_per_cycle <> 'NaN'),
  foreign key (scope_id, company_id) references core.plant (id, company_id),
  foreign key (scope_id, company_id, scope_span) references core.scope (id, company_id, span) on update cascade,
  foreign key (routing_operation_id, company_id) references core.routing_operation (id, scope_id),
  foreign key (tool_id, company_id, ref_span) references core.tool (id, company_id, scope_span) on update cascade,
  check (scope_span <@ ref_span)
);
-- Retain removed IDs so a delayed edit cannot change a replacement (ADR 0006).
create unique index operation_tool_active_key
  on core.operation_tool (scope_id, routing_operation_id, tool_id)
  where archived_at is null;
create index operation_tool_usage_idx on core.operation_tool (scope_id, tool_id);

-- ScopedDatabase sets the signed-in user for the transaction. A scope span
-- cascade alone does not change who last edited the assignment.
create function core.operation_tool_provenance() returns trigger
  language plpgsql
as $$
begin
  new.updated_by := nullif(current_setting('northmes.user_id', true), '')::uuid;
  if tg_op = 'INSERT' then
    new.created_by := new.updated_by;
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;
create trigger provenance before insert or update of pieces_per_cycle, archived_at, created_by, updated_by
  on core.operation_tool for each row execute function core.operation_tool_provenance();

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function core.operation_tool_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on core.operation_tool
  for each row execute function core.operation_tool_bump_version();

alter table core.operation_tool enable row level security;
create policy scope_select on core.operation_tool for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on core.operation_tool for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on core.operation_tool for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on core.operation_tool for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update on core.operation_tool to nm_app;

create view core.operation_tool_detail with (security_invoker = true) as
  select l.*, t.code, t.name, t.archived_at is not null as archived,
         a.code as article_number, o.operation_number
  from core.operation_tool l
  join core.tool t on t.id = l.tool_id
  join core.routing_operation o on o.id = l.routing_operation_id
  join core.routing r on r.id = o.routing_id
  join core.article a on a.id = r.article_id
  where l.archived_at is null;
grant select on core.operation_tool_detail to nm_app;
