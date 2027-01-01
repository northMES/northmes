-- migration: expand
-- Keep the historical order ID. Only active links pin the supplying plant.
alter table planning.production_order_demand
  add column active_scope_id uuid generated always as
    (case when retired_at is null then scope_id end) stored,
  add foreign key (production_order_id) references planning.production_order(id),
  add foreign key (production_order_id, active_scope_id) references planning.production_order(id, scope_id),
  drop constraint production_order_demand_production_order_id_scope_id_fkey;

-- Link writers lock both endpoints. Check the reverse direction under the
-- same row locks, including allocations hidden from the writer by RLS.
create function planning.check_line_supply() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if exists (
    select 1 from planning.production_order_demand d
    where d.customer_order_line_id = old.id and d.retired_at is null
      and (new.scope_id not in (d.scope_id, d.company_id)
        or new.article_id is distinct from old.article_id
        or new.stock_unit is distinct from old.stock_unit)
  ) then
    raise check_violation using message = 'Remove incompatible supply first';
  end if;
  return new;
end;
$$;
revoke all on function planning.check_line_supply() from public;
create trigger check_line_supply before update of scope_id, article_id, stock_unit
  on planning.customer_order_line for each row execute function planning.check_line_supply();

create function planning.check_order_supply() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  allocated numeric;
begin
  select sum(quantity) into allocated from planning.production_order_demand
    where production_order_id = old.id and retired_at is null;
  if allocated is not null and (new.quantity < allocated or new.quantity = 'NaN'
      or new.scope_id is distinct from old.scope_id
      or new.article_id is distinct from old.article_id
      or new.stock_unit is distinct from old.stock_unit) then
    raise check_violation using message = 'Remove incompatible demand first';
  end if;
  return new;
end;
$$;
revoke all on function planning.check_order_supply() from public;
create trigger check_order_supply before update of scope_id, article_id, stock_unit, quantity
  on planning.production_order for each row execute function planning.check_order_supply();
