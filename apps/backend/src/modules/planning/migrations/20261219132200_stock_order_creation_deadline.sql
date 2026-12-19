-- migration: expand
-- A retry must match the creation request even after a planner edits the deadline.
-- Leave earlier orders alone: their original deadlines are unknown.
alter table planning.production_order
  add column creation_deadline_date date,
  add column creation_deadline_time time without time zone,
  add constraint creation_deadline_check check (
    creation_deadline_time is null or (
      creation_deadline_date is not null
      and creation_deadline_time < time '24:00'
      and extract(second from creation_deadline_time) = 0
    )
  ) not valid;
