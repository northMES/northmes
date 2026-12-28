-- migration: expand
-- A placed job can reference only a machine in its own plant.
alter table core.equipment add constraint equipment_plant_key unique (id, scope_id);
grant references (id, scope_id) on core.equipment to nm_ext;
