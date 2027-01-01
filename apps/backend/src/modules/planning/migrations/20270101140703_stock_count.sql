-- migration: expand
-- Every count is a complete observation. The unique key arbitrates concurrent first counts too.
create table planning.stock_count (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null check (version > 0),
  warehouse_id uuid not null,
  article_id uuid not null,
  quantity numeric(18,6) not null check (quantity >= 0 and quantity <> 'NaN'),
  stock_unit text not null check (stock_unit in ('PIECE','METRE','KILOGRAM','LITRE')),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  counted_by uuid not null,
  counted_at timestamptz not null default clock_timestamp(),
  unique(scope_id, warehouse_id, article_id, version)
);
create index stock_count_scope_id_idx on planning.stock_count (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.stock_count_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.stock_count
  for each row execute function planning.stock_count_bump_version();

alter table planning.stock_count enable row level security;
create policy scope_select on planning.stock_count for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.stock_count for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.stock_count for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.stock_count for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert(scope_id, warehouse_id, article_id, version, quantity, stock_unit, reason, counted_by)
  on planning.stock_count to nm_app;
revoke update, delete, truncate on planning.stock_count from nm_app;
