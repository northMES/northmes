-- migration: expand
-- A manual count reads the unit under the same shared lock as the assignment.
create trigger lock_article_stock_unit before update of stock_unit on core.article
  for each row when (old.stock_unit is distinct from new.stock_unit)
  execute function core.lock_article_reference();
