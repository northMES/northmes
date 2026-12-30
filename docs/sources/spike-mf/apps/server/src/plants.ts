import { buildSchema, execute, parse, validate, visit } from "graphql";

const schema = buildSchema(`
  type Plant { id: ID! name: String! }
  type Query { plant(id: ID!): Plant }
  type Mutation { renamePlant(id: ID!, name: String!): Plant }
`);
const plants = new Map([["plant-a", { id: "plant-a", name: "Plant A" }]]);
const rootValue = {
  plant: ({ id }: { id: string }) => plants.get(id) ?? null,
  renamePlant: ({ id, name }: { id: string; name: string }) => {
    const plant = plants.get(id);
    if (!plant) return null;
    if (Array.from(name).length > 128) throw new Error("Plant name too long");
    plant.name = name;
    return plant;
  },
};

export function runPlantOperation(body: { query: string; variables?: Record<string, unknown>; operationName?: string }) {
  let document;
  try {
    document = parse(body.query, { maxTokens: 1000 });
  } catch {
    return { errors: [{ message: "Invalid query" }] };
  }
  let aliases = 0;
  visit(document, {
    Field(field) {
      if (field.alias) aliases++;
    },
  });
  if (aliases > 15) return { errors: [{ message: "Too many aliases" }] };
  const errors = validate(schema, document);
  if (errors.length) return { errors };
  return execute({ schema, document, rootValue, variableValues: body.variables, operationName: body.operationName });
}
