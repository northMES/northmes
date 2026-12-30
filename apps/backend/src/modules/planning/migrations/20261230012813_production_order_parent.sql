-- migration: expand
alter table planning.production_order
  add column parent_order_id uuid,
  add constraint production_order_parent_fk foreign key (parent_order_id, scope_id)
    references planning.production_order (id, scope_id) not valid;

create index production_order_parent_idx on planning.production_order (parent_order_id, scope_id)
  where parent_order_id is not null;
