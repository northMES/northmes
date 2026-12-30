-- migration: expand
create table deferred_cast.parent (id bigint primary key);
create table deferred_cast.child (
  parent_id integer references deferred_cast.parent(id) deferrable initially deferred
);
