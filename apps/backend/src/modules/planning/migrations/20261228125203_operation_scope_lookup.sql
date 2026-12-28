-- migration: expand
-- Keep scope first for plant reads. Before the first ANALYZE, the scope-only
-- index can cause a scan of all plant operations for each job in the join.
create index production_order_operation_scope_lookup_idx
  on planning.production_order_operation (scope_id, id);
drop index planning.production_order_operation_scope_id_idx;
