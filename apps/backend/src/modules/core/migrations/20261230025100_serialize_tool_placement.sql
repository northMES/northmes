-- migration: expand
-- A plant planner can read a company tool without having write scope there.
-- Serialize changes with placement without granting UPDATE scope to the planner.
create function core.lock_tool_change() returns trigger
  language plpgsql
as $$
declare
  tool uuid;
begin
  if tg_table_name = 'tool' then
    tool := old.id;
  else
    tool := old.tool_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('core.placement-tool:' || tool::text, 0));
  return new;
end;
$$;

create trigger lock_placement before update of archived_at on core.tool
  for each row execute function core.lock_tool_change();
create trigger lock_placement before update on core.operation_tool
  for each row execute function core.lock_tool_change();
