-- migration: expand
-- Earlier material lines have no reliable unit. Keep them unknown until replaced.
alter table planning.production_order_material
  add column stock_unit text check (stock_unit in ('PIECE','METRE','KILOGRAM','LITRE'));
create index production_order_material_stock_idx
  on planning.production_order_material(scope_id, source_warehouse_id, article_id)
  where retired_at is null;
