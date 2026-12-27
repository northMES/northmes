-- migration: expand
-- An article's current unit cannot establish the unit of an older order.
alter table planning.production_order
  add column stock_unit text,
  add column stock_unit_verified_by uuid,
  add column stock_unit_verified_at timestamptz,
  add constraint production_order_unit_verification check (
    (stock_unit_verified_by is null and stock_unit_verified_at is null)
    or (stock_unit_verified_by is not null and stock_unit_verified_at is not null
      and stock_unit is not null and status = 'released')
  ) not valid,
  add constraint production_order_stock_unit check (
    stock_unit in ('PIECE', 'METRE', 'KILOGRAM', 'LITRE')
  ) not valid;
