-- migration: expand
-- A plant reader cannot take FOR SHARE on a company row under the UPDATE policy.
-- Coordinate with the shared transaction lock in lockWarehouseForPlanning instead.
create function core.lock_warehouse_mapping() returns trigger
  language plpgsql set search_path = pg_catalog
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('core.warehouse:' || old.id::text, 0));
  return new;
end;
$$;
create trigger lock_mapping before update of plant_id, archived_at on core.warehouse
  for each row when (old.plant_id is distinct from new.plant_id
                  or old.archived_at is distinct from new.archived_at)
  execute function core.lock_warehouse_mapping();
