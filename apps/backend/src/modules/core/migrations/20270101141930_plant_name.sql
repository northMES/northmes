-- migration: expand
alter table core.plant add column version integer not null default 1;

-- scope_update checks the plant id against the transaction's write scopes.
grant update (name) on core.plant to nm_app;
create function core.bump_plant_name_version() returns trigger language plpgsql as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_plant_name_version before update of name on core.plant
  for each row execute function core.bump_plant_name_version();
