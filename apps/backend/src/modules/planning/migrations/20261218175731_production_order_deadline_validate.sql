-- migration: expand
-- Validate after the column addition has released its exclusive table lock.
alter table planning.production_order validate constraint production_order_deadline_check;
