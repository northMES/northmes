-- migration: expand
-- Onboarding changes the installation configuration (ADR 0066).
create trigger config_insert after insert on core.onboarding
  referencing new table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_update after update on core.onboarding
  referencing new table as changed_rows for each statement execute function core.bump_config_revision();
create trigger config_delete after delete on core.onboarding
  referencing old table as changed_rows for each statement execute function core.bump_config_revision();
