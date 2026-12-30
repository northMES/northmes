-- migration: expand
-- The operation version guards the whole list, including concurrent additions.
alter table planning.production_order_operation add column materials_changed_at timestamptz;
grant update (materials_changed_at) on planning.production_order_operation to nm_app;
create table planning.production_order_material (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  production_order_operation_id uuid not null,
  foreign key (production_order_operation_id, scope_id)
    references planning.production_order_operation (id, scope_id),
  article_id uuid not null,
  source_warehouse_id uuid not null,
  quantity numeric(18,6) not null check (quantity > 0 and quantity <> 'NaN'),
  note text check (length(note) between 1 and 1000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  retired_by uuid,
  check ((retired_at is null) = (retired_by is null)),
  supersedes_id uuid unique,
  unique (id, production_order_operation_id),
  foreign key (supersedes_id, production_order_operation_id)
    references planning.production_order_material (id, production_order_operation_id)
);
create index production_order_material_scope_id_idx on planning.production_order_material (scope_id);

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.production_order_material_bump_version() returns trigger
  language plpgsql
as $$
begin
  if old.retired_at is not null or new.retired_at is null then
    raise exception 'Only an active material can be retired';
  end if;
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.production_order_material
  for each row execute function planning.production_order_material_bump_version();

alter table planning.production_order_material enable row level security;
create policy scope_select on planning.production_order_material for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.production_order_material for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.production_order_material for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.production_order_material for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

create index production_order_material_operation_idx
  on planning.production_order_material (production_order_operation_id, id);
grant select, insert, update (retired_at, retired_by)
  on planning.production_order_material to nm_app;
revoke delete, truncate on planning.production_order_material from nm_app;
