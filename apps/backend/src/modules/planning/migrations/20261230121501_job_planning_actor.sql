-- migration: expand
-- Leave earlier versions unattributed. Never accept a writer supplied on the row.
alter table planning.job_order add column planning_actor_id uuid;

create function planning.record_planning_actor() returns trigger
  language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.planning_actor_id := null;
  elsif new.planning_version = new.version then
    new.planning_actor_id := nullif(current_setting('northmes.user_id', true), '')::uuid;
  else
    new.planning_actor_id := old.planning_actor_id;
  end if;
  return new;
end;
$$;

-- BEFORE triggers run in name order. Only bump_version knows which fields affect planning.
create trigger record_planning_actor before insert or update on planning.job_order
  for each row execute function planning.record_planning_actor();
