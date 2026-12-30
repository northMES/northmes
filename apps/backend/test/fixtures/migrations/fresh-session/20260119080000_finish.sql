-- migration: expand
create temporary table staging (id integer);
insert into staging values (2);
insert into fresh_session.item select id from staging;
