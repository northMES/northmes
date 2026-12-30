-- migration: expand
-- A temporary table has no application readers or tenant data.
create temporary table staging (id integer);
create function deferred_trigger.check_item() returns trigger
language plpgsql as $$ begin return new; end $$;
create constraint trigger check_item after insert on staging
  deferrable initially deferred for each row
  execute function deferred_trigger.check_item();
