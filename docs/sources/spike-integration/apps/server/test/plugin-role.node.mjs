import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { migrate } from "../src/migrate.ts";

async function setup(t) {
  const server = await new PostgreSqlContainer(process.env.PG_IMAGE ?? "postgres:18.4-alpine").start();
  t.after(() => server.stop());
  const admin = new pg.Client({ connectionString: server.getConnectionUri() });
  await admin.connect();
  const owner = new URL(server.getConnectionUri());
  owner.username = "nm_owner";
  try {
    await admin.query(`create role nm_owner login createrole password ${admin.escapeLiteral(owner.password)}`);
    await admin.query(`grant create on database ${admin.escapeIdentifier(server.getDatabase())} to nm_owner`);
    await admin.query("create role nm_app nologin");
  } finally {
    await admin.end();
  }
  const dir = mkdtempSync(join(import.meta.dirname, "role-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { owner, dir };
}

test("plugin files keep their role and only successful files are recorded", async (t) => {
  const { owner, dir } = await setup(t);
  const migrationFiles = ["first.sql", "second.sql"].map(name => join(dir, name));
  writeFileSync(migrationFiles[0], "create table sample.item (id int); insert into sample.item values (1);");
  writeFileSync(migrationFiles[1], "reset role;");
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles };
  await assert.rejects(migrate(owner.href, [plugin]), /second.sql failed: cannot set parameter "role"/i);
  writeFileSync(migrationFiles[1], "insert into sample.item values (2);");
  assert.deepEqual((await migrate(owner.href, [plugin])).applied, ["sample/second.sql"]);
});

test("a plugin cannot assume an installed sibling's owner role", async (t) => {
  const { owner, dir } = await setup(t);
  const sibling = { kind: "module", manifest: { id: "planning" }, names: { sql: "planning" }, migrationFiles: [] };
  const file = join(dir, "role.sql");
  writeFileSync(file, "set local role nm_mod_planning;");
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles: [file] };
  await assert.rejects(migrate(owner.href, [sibling, plugin]), /role.sql failed: cannot set parameter "role"/i);
});

test("plugin files cannot leave a holdable cursor open", async (t) => {
  const { owner, dir } = await setup(t);
  const file = join(dir, "cursor.sql");
  writeFileSync(file, "declare numbers cursor with hold for select 1;");
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles: [file] };
  await assert.rejects(migrate(owner.href, [plugin]), /holdable cursors/i);
});

test("a plugin migration can use a temporary table named regrole", async (t) => {
  const { owner, dir } = await setup(t);
  const file = join(dir, "staging.sql");
  writeFileSync(file, "create temporary table regrole (id integer);");
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles: [file] };
  assert.deepEqual((await migrate(owner.href, [plugin])).applied, ["sample/staging.sql"]);
});

test("plugin files cannot defer exclusion checks on temporary tables", async (t) => {
  const { owner, dir } = await setup(t);
  const file = join(dir, "slots.sql");
  writeFileSync(file, "create temp table slots (slot int4range, exclude using gist (slot with &&) deferrable initially deferred);");
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles: [file] };
  await assert.rejects(migrate(owner.href, [plugin]), /deferrable exclusion constraints/i);
});

test("deferred plugin foreign keys require matching types in every position", async (t) => {
  const { owner, dir } = await setup(t);
  const file = join(dir, "keys.sql");
  writeFileSync(file, `
    create temp table parent (a integer, b bigint, primary key (a, b));
    create temp table child (a integer, b integer,
      foreign key (a, b) references parent (a, b) deferrable initially immediate);`);
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles: [file] };
  await assert.rejects(migrate(owner.href, [plugin]), /matching column types/i);
});

test("plugin files cannot install a deferrable constraint trigger", async (t) => {
  const { owner, dir } = await setup(t);
  const file = join(dir, "check.sql");
  writeFileSync(file, `
    create table sample.item (id int);
    create function sample.check_item() returns trigger
      language plpgsql as $$ begin return new; end $$;
    create constraint trigger check_item after insert on sample.item
      deferrable initially immediate for each row execute function sample.check_item();`);
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles: [file] };
  await assert.rejects(migrate(owner.href, [plugin]), /deferrable constraint triggers/i);
});

test("consecutive plugin files get fresh sessions and a deferred failure rolls back only its file", async (t) => {
  const { owner, dir } = await setup(t);
  const migrationFiles = ["first.sql", "second.sql", "third.sql"].map(name => join(dir, name));
  const plugin = { kind: "plugin", manifest: { id: "sample" }, names: { sql: "sample" }, migrationFiles };
  writeFileSync(migrationFiles[0], `
    create temporary table staging (id int) on commit preserve rows;
    create table sample.item (id int constraint item_key unique deferrable initially deferred);
    insert into sample.item values (1);`);
  writeFileSync(migrationFiles[1], `
    create temporary table staging (id int);
    insert into sample.item values (2);`);
  writeFileSync(migrationFiles[2], "insert into sample.item values (3), (2);");
  await assert.rejects(migrate(owner.href, [plugin]), /third.sql failed: duplicate key value violates unique constraint "item_key"/);
  writeFileSync(migrationFiles[2], "insert into sample.item values (3);");
  assert.deepEqual((await migrate(owner.href, [plugin])).applied, ["sample/third.sql"]);
});
