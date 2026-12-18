// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, type Type } from '@nestjs/common';
import {
  Args,
  Extensions,
  Field,
  Float,
  ID,
  InputType,
  Int,
  Mutation,
  Resolver,
  type ReturnTypeFunc,
} from '@nestjs/graphql';
import type { CommandContract } from '@northmes/contracts';
import { z } from 'zod';
import { CycleTimeInput, CycleTimeUnit, DurationInput, DurationUnit } from '../graphql/measured.ts';
import { PLANT_FREE } from '../graphql/plant-free.ts';
import { TranslationInput } from '../graphql/translation.ts';
import { COMMAND_BUS, type Command, type CommandBus } from './command-bus.ts';
import { parseCommandInput } from './parse-input.ts';

function capitalize(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * The Mutation field of a command: its module prefix, then its name, so
 * planning.releaseProductionOrder gives planningReleaseProductionOrder.
 */
function mutationFieldName(commandName: string): string {
  const [prefix = '', name = ''] = commandName.split('.');
  return `${prefix}${capitalize(name)}`;
}

/** The bounds of GraphQL's Int, a signed 32-bit integer. */
const INT_MIN = -(2 ** 31);
const INT_MAX = 2 ** 31 - 1;

/**
 * The GraphQL scalar of a required input field, from its JSON Schema, or undefined. An integer is
 * an Int only when its schema bounds it to 32 bits, as z.int32() does (ADR 0017).
 */
function scalarOf(property: z.core.JSONSchema._JSONSchema): ReturnTypeFunc | undefined {
  if (typeof property !== 'object') return undefined;
  if (property.type === 'string' && property.format === 'uuid') return () => ID;
  if (property.type === 'string') return () => String;
  if (property.type === 'number') return () => Float;
  if (
    property.type === 'integer' &&
    property.minimum !== undefined &&
    property.minimum >= INT_MIN &&
    property.maximum !== undefined &&
    property.maximum <= INT_MAX
  ) {
    return () => Int;
  }
  return undefined;
}

/**
 * A field of a generated input type: its GraphQL type, whether it may be left out, and the
 * description its Zod schema gives it.
 */
interface InputField {
  readonly field: string;
  readonly type: ReturnTypeFunc;
  readonly optional: boolean;
  readonly description: string | undefined;
}

/** True for the JSON Schema of a list of plain strings. */
function isStringList(property: z.core.JSONSchema.JSONSchema): boolean {
  const { items } = property;
  return (
    property.type === 'array' &&
    typeof items === 'object' &&
    !Array.isArray(items) &&
    items.type === 'string' &&
    items.format === undefined
  );
}

/**
 * True for the JSON Schema of a list of translations, objects of exactly a field, a locale and a
 * text, as `translations` in @northmes/contracts gives it (ADR 0053).
 */
function isTranslationList(property: z.core.JSONSchema.JSONSchema): boolean {
  const { items } = property;
  if (property.type !== 'array' || typeof items !== 'object' || Array.isArray(items)) return false;
  const keys = Object.keys(items.properties ?? {}).sort();
  return items.type === 'object' && keys.join(' ') === 'field locale text';
}

/** Match the whole unit set, independent of declaration order or the command's field name. */
function measuredType(property: z.core.JSONSchema.JSONSchema): ReturnTypeFunc | undefined {
  const { properties, required } = property;
  const { value, unit } = properties ?? {};
  if (
    !properties ||
    property.additionalProperties ||
    Object.keys(properties).length !== 2 ||
    !required?.includes('value') ||
    !required.includes('unit') ||
    typeof value !== 'object' ||
    value.type !== 'number' ||
    typeof unit !== 'object' ||
    unit.type !== 'string' ||
    !unit.enum
  ) {
    return undefined;
  }
  const codes = unit.enum;
  const matches = (units: readonly string[]) =>
    codes.length === units.length && units.every((code) => codes.includes(code));
  if (matches(Object.values(CycleTimeUnit))) return () => CycleTimeInput;
  if (matches(Object.values(DurationUnit))) return () => DurationInput;
  return undefined;
}

/** The GraphQL type of an input field, or undefined for an unsupported JSON Schema. */
function inputFieldType(
  property: z.core.JSONSchema._JSONSchema,
  required: boolean,
): ReturnTypeFunc | undefined {
  if (typeof property !== 'object') return undefined;
  if (property.type === 'object') return measuredType(property);
  if (property.type === 'boolean') return () => Boolean;
  if (isStringList(property)) return () => [String];
  if (isTranslationList(property)) return () => [TranslationInput];
  if (!required) {
    if (property.type === 'string') return () => String;
    return property.type === 'integer' ? scalarOf(property) : undefined;
  }
  return scalarOf(property);
}

/**
 * Reject unsupported contract fields before registering the command's input type (ADR 0017).
 */
function inputFields(contract: CommandContract): InputField[] {
  const schema = z.toJSONSchema(contract.input, { io: 'input' });
  const required = new Set(schema.required);
  return Object.entries(schema.properties ?? {}).map(([field, property]) => {
    const type = inputFieldType(property, required.has(field));
    if (!type) {
      throw new Error(
        `Command ${contract.name}: input field ${field} is unsupported. Expected a required ID or number, or a required or optional string, boolean, 32-bit integer, list of strings, list of translations, cycle time or duration.`,
      );
    }
    const description = typeof property === 'object' ? property.description : undefined;
    return { field, type, optional: !required.has(field), description };
  });
}

/** The input type of a command's mutation, with these fields. */
function inputType(fields: readonly InputField[], typeName: string, fieldName: string): Type {
  const Input = { [typeName]: class {} }[typeName] as Type;
  for (const { field, type, optional, description } of fields) {
    Field(type, { nullable: optional, description })(Input.prototype, field);
  }
  InputType(typeName, { description: `The input of ${fieldName}.` })(Input);
  return Input;
}

/** The input type of each contract, so a command's type is registered once. */
const inputTypes = new WeakMap<CommandContract, Type>();

/**
 * The GraphQL input type of a command, built from its contract and named after its Mutation
 * field, such as CoreCreateArticleInput for core.createArticle. A module's own mutation resolver
 * takes it as the type of its input argument, and hands the input to the module's service, which
 * parses it with parseCommandInput and sends it to the command bus (ADR 0073).
 */
export function commandInput(contract: CommandContract): Type {
  const known = inputTypes.get(contract);
  if (known) return known;
  const fieldName = mutationFieldName(contract.name);
  const Input = inputType(inputFields(contract), `${capitalize(fieldName)}Input`, fieldName);
  inputTypes.set(contract, Input);
  return Input;
}

/**
 * The options of a command mutation's input argument: the command's input type, which this
 * registers, and its description. A module's own mutation resolver passes them to
 * `@Args('input', ...)`.
 */
export function commandInputArg(contract: CommandContract): {
  readonly type: () => Type;
  readonly description: string;
} {
  const Input = commandInput(contract);
  return { type: () => Input, description: `The input of the command ${contract.name}.` };
}

/**
 * A resolver class with the command's Mutation field. Its one argument, input, has the input type
 * built from the contract, and the field parses the input with the contract and sends the result
 * to the command bus. A plant-free command's field carries the plant-free mark (ADR 0066).
 */
export function mutationResolver(
  command: Command,
  returns: ReturnTypeFunc,
  { plantFree }: { readonly plantFree?: true } = {},
): Type {
  const fieldName = mutationFieldName(command.contract.name);
  const inputArg = commandInputArg(command.contract);

  @Resolver()
  class CommandResolver {
    constructor(@Inject(COMMAND_BUS) private readonly bus: CommandBus) {}

    @Mutation(returns, { name: fieldName, description: command.contract.description })
    @Extensions({ [PLANT_FREE]: plantFree === true })
    run(@Args('input', inputArg) input: unknown): Promise<unknown> {
      return this.bus.run(command, parseCommandInput(command.contract, input));
    }
  }
  // Nest's messages name the class, so it carries the field's name.
  Object.defineProperty(CommandResolver, 'name', { value: `${capitalize(fieldName)}Mutation` });
  return CommandResolver;
}
