-- migration: expand
-- Company headers and delivering plant lines (ADR 0007, PO-73).
create table planning.customer_order (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  version integer not null default 1,
  number text not null check (length(number) between 1 and 32),
  customer_id uuid not null references core.customer(id),
  customer_own_number text check (length(customer_own_number) between 1 and 64),
  foreign key (scope_id, scope_id) references core.scope(id, company_id),
  unique (id, scope_id)
);
create unique index customer_order_number_idx on planning.customer_order (scope_id, lower(number));

-- Every update bumps version, also one that plain SQL makes (ADR 0006).
create function planning.customer_order_bump_version() returns trigger
  language plpgsql
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger bump_version before update on planning.customer_order
  for each row execute function planning.customer_order_bump_version();

alter table planning.customer_order enable row level security;
create policy scope_select on planning.customer_order for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.customer_order for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.customer_order for update to nm_app
  using      (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.customer_order for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));

grant select, insert, update(number, customer_id, customer_own_number) on planning.customer_order to nm_app;

create table planning.customer_order_line (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  company_id uuid not null,
  version integer not null default 1,
  customer_order_id uuid not null,
  line_number integer not null check (line_number > 0),
  article_id uuid not null references core.article(id),
  stock_unit text not null check (stock_unit in ('PIECE','METRE','KILOGRAM','LITRE')),
  quantity numeric(18,6) not null check (quantity > 0 and quantity <> 'NaN'),
  allocated_quantity numeric(18,6) not null default 0 check (allocated_quantity between 0 and quantity),
  expected_delivery_date date not null,
  foreign key (scope_id, company_id) references core.scope(id, company_id),
  foreign key (customer_order_id, company_id) references planning.customer_order(id, scope_id),
  unique (customer_order_id, line_number),
  unique (id, company_id)
);
create index customer_order_line_scope_idx on planning.customer_order_line(scope_id, expected_delivery_date, id);
create trigger bump_version before update on planning.customer_order_line
  for each row execute function planning.customer_order_bump_version();
alter table planning.customer_order_line enable row level security;
create policy scope_select on planning.customer_order_line for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.customer_order_line for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.customer_order_line for update to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.customer_order_line for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
grant select, insert(id, scope_id, company_id, customer_order_id, line_number, article_id, stock_unit, quantity, expected_delivery_date),
  update(scope_id, article_id, stock_unit, quantity, expected_delivery_date) on planning.customer_order_line to nm_app;

create view planning.customer_order_line_detail with (security_invoker = true) as
  select l.*, h.number as order_number, h.customer_own_number, h.customer_id
  from planning.customer_order_line l join planning.customer_order h on h.id=l.customer_order_id;
grant select on planning.customer_order_line_detail to nm_app;

create table planning.production_order_demand (
  id uuid primary key default uuidv7(),
  scope_id uuid not null,
  company_id uuid not null,
  version integer not null default 1,
  production_order_id uuid not null,
  customer_order_line_id uuid not null,
  quantity numeric(18,6) not null check (quantity > 0 and quantity <> 'NaN'),
  retired_at timestamptz,
  check (company_id <> scope_id),
  foreign key (scope_id, company_id) references core.scope(id, company_id),
  foreign key (production_order_id, scope_id) references planning.production_order(id, scope_id),
  foreign key (customer_order_line_id, company_id) references planning.customer_order_line(id, company_id)
);
create unique index demand_active_pair on planning.production_order_demand(production_order_id, customer_order_line_id)
  where retired_at is null;
create index demand_line_idx on planning.production_order_demand(customer_order_line_id, scope_id) where retired_at is null;
create index demand_scope_idx on planning.production_order_demand(scope_id, id);
create trigger bump_version before update on planning.production_order_demand
  for each row execute function planning.customer_order_bump_version();
alter table planning.production_order_demand enable row level security;
create policy scope_select on planning.production_order_demand for select to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.read_scopes', true), ''))::uuid[]));
create policy scope_insert on planning.production_order_demand for insert to nm_app
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_update on planning.production_order_demand for update to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]))
  with check (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
create policy scope_delete on planning.production_order_demand for delete to nm_app
  using (scope_id = any ((select nullif(current_setting('northmes.write_scopes', true), ''))::uuid[]));
grant select, insert(scope_id, company_id, production_order_id, customer_order_line_id, quantity),
  update(quantity, retired_at) on planning.production_order_demand to nm_app;

-- A plant can supply a company line but cannot write it or see other plants' links.
-- Apply only the delta of an RLS-checked link. Both foreign keys fix the company.
create function planning.apply_demand_quantity() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  delta numeric := case when new.retired_at is null then new.quantity else 0 end;
  capacity numeric;
begin
  if tg_op = 'UPDATE' then
    if old.retired_at is not null then raise exception 'Demand already retired'; end if;
    delta := delta - old.quantity;
  end if;
  -- Serialize writers on the supplying order before reading the active total.
  select quantity into strict capacity from planning.production_order
    where id = new.production_order_id and scope_id = new.scope_id for no key update;
  if (select sum(quantity) from planning.production_order_demand
      where production_order_id = new.production_order_id and retired_at is null) > capacity then
    raise check_violation using message = 'Demand exceeds production quantity';
  end if;
  update planning.customer_order_line l set allocated_quantity = l.allocated_quantity + delta
    from planning.production_order p
    where l.id = new.customer_order_line_id and l.company_id = new.company_id
      and l.scope_id in (new.scope_id, new.company_id)
      and p.id = new.production_order_id and p.scope_id = new.scope_id and p.article_id = l.article_id
      and (new.retired_at is not null or p.stock_unit = l.stock_unit);
  if not found then raise exception 'Incompatible demand'; end if;
  return null;
end;
$$;
revoke all on function planning.apply_demand_quantity() from public;
create trigger apply_demand after insert or update on planning.production_order_demand
  for each row execute function planning.apply_demand_quantity();

create view planning.demand_detail with (security_invoker = true) as
  select d.id, d.scope_id, d.version, d.production_order_id, d.customer_order_line_id, d.quantity,
    p.number as production_order_number, p.version as production_order_version,
    l.customer_order_id, l.line_number, l.article_id, l.version as line_version,
    h.number as customer_order_number, h.customer_id
  from planning.production_order_demand d
  join planning.production_order p on p.id=d.production_order_id
  join planning.customer_order_line l on l.id=d.customer_order_line_id
  join planning.customer_order h on h.id=l.customer_order_id
  where d.retired_at is null;
grant select on planning.demand_detail to nm_app;
