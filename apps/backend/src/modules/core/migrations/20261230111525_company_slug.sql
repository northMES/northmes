-- migration: expand
-- The URL belongs to core. Better Auth keeps the company id as its organization slug.
alter table core.company add column slug text unique;

create function core.assign_company_slug() returns trigger
  language plpgsql set search_path = pg_catalog
as $$
declare
  base text;
  suffix integer := 1;
begin
  if tg_op = 'UPDATE' and old.slug is not null then
    new.slug := old.slug;
    return new;
  end if;

  -- Company creation is rare. Serialize allocation across names because 'Mill 2'
  -- competes with the second 'Mill' for the same URL.
  perform pg_advisory_xact_lock(hashtextextended('core.company.slug', 0));
  base := regexp_replace(normalize(new.name, NFKD), U&'[\0300-\036f]', '', 'g');
  base := regexp_replace(lower(base collate "C"), '[^a-z0-9]+', '-', 'g');
  base := coalesce(nullif(rtrim(left(ltrim(base, '-'), 40), '-'), ''), 'company');
  new.slug := base;
  while new.slug in (
    'api', 'graphql', 'mcp', 'health', 'modules', 'assets', 'shared', 'station', 'settings',
    'admin', 'sign-in'
  ) or exists (select from core.company where slug = new.slug) loop
    suffix := suffix + 1;
    new.slug := rtrim(left(base, 39 - length(suffix::text)), '-') || '-' || suffix;
  end loop;
  return new;
end;
$$;
create trigger assign_company_slug before insert or update of slug on core.company
  for each row execute function core.assign_company_slug();

-- Allocate in id order so a restore gives the same company the unsuffixed name.
do $$
declare
  company_id uuid;
begin
  for company_id in select id from core.company order by id loop
    update core.company set slug = null where id = company_id;
  end loop;
end;
$$;
alter table core.company alter column slug set not null;
