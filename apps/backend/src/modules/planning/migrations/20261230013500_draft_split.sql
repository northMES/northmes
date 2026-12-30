-- migration: expand
-- Both kinds share the draft owner policy and the unique key on (draft_id,job_order_id).
alter table planning.draft_change
  add column kind text not null default 'move',
  add column new_job_order_id uuid,
  add column quantity numeric(18,6),
  alter column equipment_id drop not null,
  alter column setup_start_at drop not null,
  alter column run_start_at drop not null,
  alter column end_at drop not null,
  alter column planned_run_s drop not null,
  alter column planned_setup_s drop not null,
  add constraint draft_change_kind check (
    (kind='move' and new_job_order_id is null and quantity is null
      and num_nonnulls(equipment_id,setup_start_at,run_start_at,end_at,planned_run_s,planned_setup_s)=6)
    or (kind='split' and new_job_order_id is not null and new_job_order_id<>job_order_id
      and quantity is not null and quantity>0 and quantity<>'NaN'
      and num_nonnulls(equipment_id,setup_start_at,run_start_at,end_at,planned_run_s,planned_setup_s)=0)
  ),
  add unique(draft_id,new_job_order_id);
