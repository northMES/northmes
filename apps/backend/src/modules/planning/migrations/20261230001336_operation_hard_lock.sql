-- migration: expand
alter table planning.production_order_operation add column is_locked boolean not null default false;
grant update (is_locked) on planning.production_order_operation to nm_app;
