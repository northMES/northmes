-- migration: expand
-- Older writers leave history unknown (SQL null). An empty array means no placement changed.
-- Within a placement, a null tool id means the job had no tool selected.
alter table planning.schedule_commit
  add column placement_tools jsonb check (jsonb_typeof(placement_tools) = 'array');
