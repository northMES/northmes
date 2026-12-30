-- migration: expand
-- A plant reader cannot take FOR SHARE on a company article under the update policy.
-- Serialize changes that can invalidate a new reference with lockArticleForPlanning.
create function core.lock_article_reference() returns trigger
  language plpgsql set search_path = pg_catalog
as $$
declare
  article uuid;
begin
  if tg_table_name = 'article_plant' then
    article := old.article_id;
  else
    article := old.id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('core.article:' || article::text, 0));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger lock_article_reference before update of archived_at, all_plants on core.article
  for each row when (old.archived_at is distinct from new.archived_at
                  or old.all_plants is distinct from new.all_plants)
  execute function core.lock_article_reference();

-- Writers replace explicit assignments by deleting the old rows and inserting the new ones.
create trigger lock_article_reference before delete on core.article_plant
  for each row execute function core.lock_article_reference();
