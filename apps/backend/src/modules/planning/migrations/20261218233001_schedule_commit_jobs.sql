-- migration: expand
-- The conflict history field finds the last save containing each job.
create index schedule_commit_jobs_idx on planning.schedule_commit using gin (job_order_ids);
