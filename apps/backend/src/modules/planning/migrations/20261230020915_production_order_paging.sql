-- migration: expand
create index production_order_paging_idx
  on planning.production_order (scope_id, number, id);
