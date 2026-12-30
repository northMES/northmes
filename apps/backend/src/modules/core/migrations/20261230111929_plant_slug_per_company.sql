-- migration: contract
-- Older servers resolve the first matching bare slug, which is unsafe after this change.
alter table core.plant
  drop constraint plant_slug_key,
  add constraint plant_company_id_slug_key unique (company_id, slug);
