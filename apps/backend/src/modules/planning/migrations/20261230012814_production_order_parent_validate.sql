-- migration: expand
alter table planning.production_order validate constraint production_order_parent_fk;
