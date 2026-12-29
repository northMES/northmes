-- migration: expand
-- Existing orders have no recorded deadline. Leave them undated rather than guessing
-- from the release date or applying today's plant rule to a historical order.
alter table planning.production_order
  add column deadline_date date,
  add column deadline_time time without time zone,
  add constraint production_order_deadline_check check (
    (deadline_date is null or deadline_date between date '0001-01-01' and date '9999-12-31')
    and (deadline_time is null or (
      deadline_date is not null
      and deadline_time < time '24:00'
      and extract(second from deadline_time) = 0
    ))
  ) not valid;
