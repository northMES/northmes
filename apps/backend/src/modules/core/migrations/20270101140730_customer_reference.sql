-- migration: expand
-- Planning records refer to existing customers even after archive.
grant references (id) on core.customer to nm_ext;
