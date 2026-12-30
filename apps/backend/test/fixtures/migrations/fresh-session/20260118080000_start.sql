-- migration: expand
create temporary table staging (id integer) on commit preserve rows;
insert into staging values (1);
create table fresh_session.item as select id from staging;
grant select on fresh_session.item to nm_app;
