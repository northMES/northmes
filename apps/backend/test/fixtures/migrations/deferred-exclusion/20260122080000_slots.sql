-- migration: expand
create table deferred_exclusion.slots (
  slot int4range,
  exclude using gist (slot with &&) deferrable initially immediate
);
