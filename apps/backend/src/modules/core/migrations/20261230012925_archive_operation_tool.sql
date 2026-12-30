-- migration: contract
-- Keep every assignment id reserved (ADR 0006). A new assignment of the same
-- tool to this operation gets a new id and its own version history.
alter table core.operation_tool add column archived_at timestamptz;
revoke delete on core.operation_tool from nm_app;
create unique index operation_tool_active_key
  on core.operation_tool (scope_id, routing_operation_id, tool_id)
  where archived_at is null;
alter table core.operation_tool
  drop constraint operation_tool_scope_id_routing_operation_id_tool_id_key;

-- A removed assignment disappears even if the tool itself is later restored.
-- Keep the existing view columns in order and append the new column.
create or replace view core.operation_tool_detail with (security_invoker = true) as
  select l.id, l.scope_id, l.version, l.company_id, l.scope_span, l.ref_span,
         l.routing_operation_id, l.tool_id, l.pieces_per_cycle,
         t.code, t.name, t.archived_at is not null as archived,
         a.code as article_number, o.operation_number, l.archived_at
  from core.operation_tool l
  join core.tool t on t.id = l.tool_id
  join core.routing_operation o on o.id = l.routing_operation_id
  join core.routing r on r.id = o.routing_id
  join core.article a on a.id = r.article_id
  where l.archived_at is null;
