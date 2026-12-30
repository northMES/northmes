import assert from "node:assert/strict";
import test from "node:test";
import { runPlantOperation } from "../src/plants.ts";

test("the alias budget includes fragment fields and applies before mutations", async () => {
  const fields = Array.from({ length: 15 }, (_, i) => `a${i}: name`).join(" ");
  const allowed = await runPlantOperation({ query: `{ plant(id:"plant-a") { ${fields} } }` });
  assert.equal(allowed.data.plant.a14, "Plant A");
  const refused = await runPlantOperation({
    query: `mutation { changed: renamePlant(id:"plant-a", name:"Other") { ...Names } }
            fragment Names on Plant { ${fields} }`,
  });
  assert.equal(refused.errors?.[0].message, "Too many aliases");
  const read = await runPlantOperation({ query: '{ plant(id:"plant-a") { name } }' });
  assert.equal(read.data.plant.name, "Plant A");
});

test("a name over 128 characters is neither returned nor saved", async (t) => {
  const rename = name => runPlantOperation({
    query: 'mutation Rename($name:String!) { renamePlant(id:"plant-a", name:$name) { name } }',
    variables: { name },
    operationName: "Rename",
  });
  t.after(() => rename("Plant A"));
  const limit = "A".repeat(128);
  assert.equal((await rename(limit)).data.renamePlant.name, limit);
  const refused = await rename(limit + "B");
  assert.equal(refused.errors?.[0].message, "Plant name too long");
  assert.equal(refused.data.renamePlant, null);
  const read = await runPlantOperation({ query: '{ plant(id:"plant-a") { name } }' });
  assert.equal(read.data.plant.name, limit);
});
