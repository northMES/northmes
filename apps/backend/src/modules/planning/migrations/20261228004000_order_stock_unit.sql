-- migration: expand
-- An article's current unit cannot establish the unit of an older order.
alter table planning.production_order
  add column stock_unit text,
  add constraint production_order_stock_unit check (
    stock_unit in ('PIECE', 'METRE', 'KILOGRAM', 'LITRE')
  ) not valid;
