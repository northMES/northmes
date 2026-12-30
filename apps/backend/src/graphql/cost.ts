// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type GraphQLField,
  type GraphQLNamedType,
  type GraphQLSchema,
  getNamedType,
  getNullableType,
  getOperationAST,
  isCompositeType,
  isInterfaceType,
  isListType,
  isObjectType,
  Kind,
  type SelectionSetNode,
  type ValueNode,
  valueFromAST,
} from 'graphql';

/** The arguments that set how many items a list or connection field returns (ADR 0016). */
const slicingArguments = ['last', 'before', 'first'] as const;

/** The field of a connection that holds its items, sized by the connection's first or last. */
const sizedField = 'edges';

interface CostWalk {
  readonly schema: GraphQLSchema;
  readonly fragments: ReadonlyMap<string, FragmentDefinitionNode>;
  readonly fragmentCosts: Map<string, number>;
  nestedUnboundedList: boolean;
  readonly variables: Readonly<Record<string, unknown>>;
  readonly defaults: ReadonlyMap<string, ValueNode>;
  readonly defaultListSize: number;
}

/** The fields of an object or interface type, and none for a union. */
function fieldsOf(
  type: GraphQLNamedType | undefined,
): Record<string, GraphQLField<unknown, unknown>> {
  return isObjectType(type) || isInterfaceType(type) ? type.getFields() : {};
}

/**
 * The page size that `node` asks for with first or last: the argument's value, the variable it
 * names, or the argument's default in the schema. Undefined when the field has no such argument.
 */
function sliceOf(
  node: FieldNode,
  field: GraphQLField<unknown, unknown>,
  walk: CostWalk,
): number | undefined {
  for (const name of slicingArguments) {
    const definition = field.args.find((arg) => arg.name === name);
    if (!definition) continue;
    const given = node.arguments?.find((arg) => arg.name.value === name);
    let input = given?.value;
    if (input?.kind === Kind.VARIABLE && walk.variables[input.name.value] === undefined)
      input = walk.defaults.get(input.name.value);
    const value = input
      ? valueFromAST(input, definition.type, walk.variables)
      : definition.defaultValue;
    // A before cursor selects backward paging even when first is present.
    if (name === 'before' && value != null) return walk.defaultListSize;
    if (typeof value === 'number') return Math.max(0, value);
  }
  return undefined;
}

/**
 * The cost of a selection set on `type`: each object costs 1, a scalar nothing, and a list the
 * cost of one item times its size. A connection's edges take the size of the connection field's
 * first or last (`slice`). Fixed-size lists can override the default when they have no slice.
 */
function costOf(
  selectionSet: SelectionSetNode | undefined,
  type: GraphQLNamedType | undefined,
  walk: CostWalk,
  slice: number | undefined,
  insideUnboundedList = false,
): number {
  if (!selectionSet) return 0;
  let cost = 0;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.INLINE_FRAGMENT) {
      const condition = selection.typeCondition?.name.value;
      const inner = condition ? walk.schema.getType(condition) : type;
      cost += costOf(selection.selectionSet, inner ?? undefined, walk, slice, insideUnboundedList);
      continue;
    }
    if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const name = selection.name.value;
      const fragment = walk.fragments.get(name);
      if (!fragment) continue;
      // The fragment fixes its type, but edges inherit the enclosing connection's page size.
      const key = `${name}:${slice}:${insideUnboundedList}`;
      let price = walk.fragmentCosts.get(key);
      if (price === undefined) {
        // Break cycles even if a caller passes an unvalidated document.
        walk.fragmentCosts.set(key, 0);
        const inner = walk.schema.getType(fragment.typeCondition.name.value) ?? undefined;
        price = costOf(fragment.selectionSet, inner, walk, slice, insideUnboundedList);
        walk.fragmentCosts.set(key, price);
      }
      cost += price;
      continue;
    }
    const name = selection.name.value;
    // Every invocation expands the pattern, even when the caller only reads revision.
    // Reserve half the operation budget for that work. The response can contain 50,000
    // windows across 100 machines, so charge each selection, including aliased endpoints.
    if (type === walk.schema.getQueryType() && name === 'coreAvailability') cost += 10_000;
    if (type?.name === 'AvailabilityWindow') {
      // Unaliased client metadata merges into one response key, even across fragments.
      if (name === '__typename' && !selection.alias) continue;
      // The response repeats each key for every window. The base cost covers
      // 16 characters, then the machines multiplier charges for each extra byte.
      cost += 15 + Math.max(0, (selection.alias?.value.length ?? 0) - 16);
      continue;
    }
    const field = fieldsOf(type)[name];
    if (name.startsWith('__') || !field) continue;
    // Each selection reads the server time zone catalogue and checks it against Temporal.
    if (
      type?.name === 'Query' &&
      (name === 'coreCalendarTimeZones' || name === 'corePlantTimeZones')
    ) {
      cost += 1000;
      continue;
    }
    // A deviation can return 100 UUIDs. Charge one unit per ten IDs (about 400 bytes)
    // for each selection, including aliases, even though individual scalars are free.
    if (type?.name === 'CalendarDeviation' && name === 'equipmentIds') {
      cost += 10;
      continue;
    }
    const named = getNamedType(field.type);
    if (!isCompositeType(named)) continue;
    const ownSlice = sliceOf(selection, field, walk);
    const unbounded = field.extensions?.unboundedList === true;
    if (unbounded && insideUnboundedList) {
      walk.nestedUnboundedList = true;
      return 0;
    }
    // Some resolvers do bounded work independent of the selected child fields.
    // Charge each occurrence, including aliases, before execution and rate limiting.
    const extra = field.extensions?.additionalCost;
    const children = costOf(
      selection.selectionSet,
      named,
      walk,
      ownSlice,
      insideUnboundedList || unbounded,
    );
    const item = 1 + (typeof extra === 'number' && extra > 0 ? extra : 0) + children;
    if (type?.name === 'CalendarAvailability' && name === 'machines') {
      cost += 100 * item;
      continue;
    }
    if (type?.name === 'MachineAvailability' && name === 'windows') {
      // 60 units per machine for the list, plus 15 per endpoint or metadata alias.
      cost += 60 + children;
      continue;
    }
    if (!isListType(getNullableType(field.type))) {
      cost += item;
      continue;
    }
    const unsliced =
      named.name === 'CalendarDeviation'
        ? 500
        : named.name === 'WorkloadBucket'
          ? 5000
          : walk.defaultListSize;
    const size = name === sizedField && slice !== undefined ? slice : (ownSlice ?? unsliced);
    cost += size * item;
  }
  return cost;
}

/**
 * The cost of the operation that `operationName` picks in `document`, with its variables, by the
 * model of plan 05 that Hive's demandControl used: an object costs 1, a scalar nothing, and a list
 * multiplies the cost of one item by the number it may return. 100 orders with 100 operations each
 * cost 1 + 100 × (3 + 100 × 2) = 20 301.
 */
export function operationCost(
  schema: GraphQLSchema,
  document: DocumentNode,
  options: {
    readonly operationName?: string | null | undefined;
    readonly variables?: Readonly<Record<string, unknown>> | null | undefined;
    readonly defaultListSize: number;
  },
): number {
  const operation = getOperationAST(document, options.operationName);
  if (!operation) return 0;
  const fragments = new Map(
    document.definitions
      .filter((definition) => definition.kind === Kind.FRAGMENT_DEFINITION)
      .map((fragment) => [fragment.name.value, fragment]),
  );
  const walk: CostWalk = {
    schema,
    fragments,
    fragmentCosts: new Map(),
    nestedUnboundedList: false,
    variables: options.variables ?? {},
    defaults: new Map(
      operation.variableDefinitions?.flatMap(({ variable, defaultValue }) =>
        defaultValue ? [[variable.name.value, defaultValue] as const] : [],
      ),
    ),
    defaultListSize: options.defaultListSize,
  };
  const root = schema.getRootType(operation.operation) ?? undefined;
  const cost = costOf(operation.selectionSet, root, walk, undefined);
  // No page size bounds this product. Refuse it even under a zero-sized parent page.
  return walk.nestedUnboundedList ? Number.MAX_SAFE_INTEGER : cost;
}
