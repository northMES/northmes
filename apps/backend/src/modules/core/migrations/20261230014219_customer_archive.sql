-- migration: expand
-- The kit writes the scope span. Existing customers and older writers can omit it:
-- the company FK and scope equality already enforce the only allowed scope.
alter table core.customer
  add column archived_at timestamptz,
  add column scope_span int8range,
  add constraint customer_scope_fkey foreign key (scope_id, company_id, scope_span)
    references core.scope (id, company_id, span) on update cascade,
  add column translations jsonb not null default '[]' check (translations = '[]'::jsonb);
