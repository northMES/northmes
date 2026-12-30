-- migration: expand
create table deferred_key.parent (id integer primary key);
create table deferred_key.item (
  id integer primary key,
  parent_id integer constraint item_parent references deferred_key.parent(id)
    deferrable initially deferred
);
grant select on deferred_key.item to nm_app;
insert into deferred_key.item values (1, 1);
insert into deferred_key.parent values (1);
