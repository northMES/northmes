-- migration: expand
-- Look up a whole order's operations with the read scope in the same index.
-- Before ANALYZE, a bitmap intersection can scan the plant once per order.
create index production_order_operation_order_scope_idx
  on planning.production_order_operation (production_order_id, scope_id);
