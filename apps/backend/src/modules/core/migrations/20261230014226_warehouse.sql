-- migration: expand
-- Company-owned register. The mapped plant belongs to the same company.
create table core.warehouse (
  id uuid primary key default uuidv7(),
  company_id uuid not null,
  -- The row's scope node and that node's span, which the foreign key below keeps in step.
  scope_id uuid not null check (scope_id = company_id),
  scope_span int8range not null,
  version integer not null default 1,
  code text not null
    constraint warehouse_code_check check (code = btrim(code) and length(code) between 1 and 32),
  -- Codes compare without case. Stored, because Postgres cannot index a virtual column.
  code_key text generated always as (lower(code)) stored,
  name text not null
    constraint warehouse_name_check check (name = btrim(name) and length(name) between 1 and 200),
  -- The translations of the name (ADR 0053).
  translations jsonb not null default '[]'
    constraint warehouse_translations_check check (jsonb_typeof(translations) = 'array'),
  plant_id uuid not null,
  foreign key (plant_id, company_id) references core.plant (id, company_id),
  -- A row is archived, never deleted, and keeps its code.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint warehouse_scope_fkey foreign key (scope_id, company_id, scope_span)
    references core.scope (id, company_id, span) on update cascade,
  -- All warehouses of the company share its span, even across plants and after archive.
  constraint warehouse_code_excl
    exclude using gist (company_id with =, code_key with =, scope_span with &&)
);
-- The default order of a register's list, by code with id as the tie-breaker (ADR 0016).
create index warehouse_scope_code_idx on core.warehouse (scope_id, code, id);
-- A lookup by code, which stays index-backed under row-level security (ADR 0009).
create index warehouse_scope_code_key_idx on core.warehouse (scope_id, code_key);

-- Every update bumps version and moves updated_at on, also one that plain SQL makes (ADR 0006).
create function core.warehouse_touch() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger touch before update on core.warehouse
  for each row execute function core.warehouse_touch();

alter table core.warehouse enable row level security;
-- A plant request includes the company in its scope sets. Require the mapped plant too,
-- including for command targets, so neither counts nor version errors disclose siblings.
create policy scope_select on core.warehouse for select to nm_app
  using (array[scope_id, plant_id] <@ (select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]);
create policy scope_insert on core.warehouse for insert to nm_app
  with check (array[scope_id, plant_id] <@ (select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]);
create policy scope_update on core.warehouse for update to nm_app
  using      (array[scope_id, plant_id] <@ (select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[])
  with check (array[scope_id, plant_id] <@ (select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]);
create policy scope_delete on core.warehouse for delete to nm_app
  using (array[scope_id, plant_id] <@ (select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]);

grant select, insert, update, delete on core.warehouse to nm_app;
