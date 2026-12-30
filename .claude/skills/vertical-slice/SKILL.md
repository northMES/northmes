---
name: vertical-slice
description: NorthMES recipe for a slice through a backend module, from its table to the GraphQL field a client calls: the module layout (api, core, infrastructure, public-api.ts), migration, Kysely types, service, entity type and query, MIT contract, command handler and its generated mutation. Use when adding a table, a query or entity field, a reference to another module's entity, a command or a contracts package export, when placing or naming a backend module file, or when a command, contract, mutation, layout lint or boundary error needs its meaning.
---

# Vertical slice

A slice runs from a module's table to the field a client calls in the one GraphQL schema that `apps/backend` serves. The first slice lists production orders with core's article names and releases an order through the command bus (E02-S04); the files below are that slice. Reads go through the module's service and the ScopedDatabase. Every write is a command: its contract lives in the module's MIT contracts package, its handler in the module's `core/`, and the SDK generates its mutation (ADR 0012). The test harness, fixtures and the database errors are in the `db-test` skill.

## Module layout

A backend module is a plain Nest module in `apps/backend/src/modules/<id>`, with no manifest (ADR 0070). `apps/backend/src/modules.ts` lists it in dependency order with its id and `dependsOn`; AppModule imports it in that order, and migrate applies its migrations in that order, before any plugin's.

```text
apps/backend/src/modules/<id>/
  <id>.module.ts          the module's Nest module: imports one module per entity of api/
  public-api.ts           what other modules may import; the boundary check refuses any other file
  migrations/             <UTC timestamp>_<slug>.sql
  api/                    the inbound GraphQL surface; never touches the database
    <entity>/
      <entity>.module.ts  imports the service module, provides the resolvers and the mutations
      types/              <entity>.type.ts, one object type per file, with a to<Type> mapper
                          only when the service's record differs from the type
      inputs/             <name>.input.ts, one input type per file, for query arguments
      queries/            <entity>.query.resolver.ts, and <entity>.list.ts for a defineList list
      fields/             <entity>.field.resolver.ts with the loaders it uses
      mutations/          <command>.mutation.ts, one per command
      subscriptions/      <entity>.subscription.resolver.ts
  core/                   services and command handlers; never imports @nestjs/graphql
    <entity>.service.ts
    <entity>-service.module.ts
    commands/             <command>.handler.ts, and the context type of the module's commands
  infrastructure/         database.ts with the Kysely table types, and clients of other systems
```

File names carry their kind: `article.type.ts`, `create-article.input.ts`, `article.query.resolver.ts`, `production-order.field.resolver.ts`, `release-production-order.mutation.ts`, `release-production-order.handler.ts`. Create only the folders an entity needs. Biome enforces the two import rules with `style/noRestrictedImports` overrides in `biome.json`: `core/` may not import `@nestjs/graphql`, and `api/` may not import `@northmes/sdk/data`, `kysely`, `pg`, an `infrastructure/` file or the backend's `db/`.

Where a change goes:

- A new table: its migration in `migrations/`, its table type in `infrastructure/database.ts`.
- A new query: a method on the service in `core/`, the root field on `api/<entity>/queries/<entity>.query.resolver.ts`, and its argument types in `inputs/`.
- A new field: a plain field on the type in `types/`; a field that reads another module or a batch is a `@ResolveField` in `fields/`.
- An archivable entity: an `archived_at timestamptz` column, `archivable: true` on its `defineList`, which gives the root field `includeArchived: Boolean = false` and hides archived rows without it, and archive and restore commands; a handler that changes the entity refuses an archived one with `core.archived`, as `refuseArchived` in `core/core/commands/article-target.ts` does (ADR 0006, ADR 0016).
- A read that needs a permission beyond a row's scope, such as reading users or roles: the service calls `requestScope(permission)` from `core/core/access/request-scope.ts`, which answers the request's plant and company or throws `core.forbidden`, as `RoleService` and `UserService` do. A field that needs one, such as `RoleAssignment.role`, reads through a loader whose batch calls such a service, so the field is null with `FORBIDDEN` and the rest of the answer stays.
- A new command: its contract in the contracts package, its handler in `core/commands/`, its mutation in `api/<entity>/mutations/`, listed in the entity module's providers.
- A new entity: `api/<entity>/` with its module, imported by `<id>.module.ts`, and its service with a service module in `core/`.
- Something other modules need: export it from `public-api.ts`, usually the service, its service module, its record type and the object type.

## Files

In the order a slice builds them:

1. `apps/backend/src/modules/planning/migrations/20261008131056_production_order.sql`: the table from `pnpm gen:migration`, with its four policies and the trigger that bumps `version` on every update. A table that another module points at by foreign key also grants `references (id)` to `nm_ext`, as `apps/backend/src/modules/core/migrations/20261008125631_article.sql` does.
2. `apps/backend/src/modules/planning/infrastructure/database.ts`: the Kysely table types by schema-qualified name. They are written by hand until generated types arrive (ADR 0006), so they change with every migration of the module.
3. `apps/backend/src/modules/planning/core/production-order.service.ts` and `production-order-service.module.ts`: the service and the Nest module that provides and exports it, with no resolvers. The service injects `DATABASE` (`ScopedDatabase` from `@northmes/sdk/data`) and reads in its own transaction; `recordColumns` names the columns of the record it hands out.
4. `apps/backend/src/modules/planning/public-api.ts`: the service, its module and its record types, for other modules. `scripts/lint/module-boundaries.mjs` allows an import of another backend module only through this file (ADR 0070).
5. `apps/backend/src/modules/planning/api/production-order/types/production-order.type.ts` and `queries/production-order.query.resolver.ts`: the code-first entity and the prefixed root field `planningProductionOrders`. The resolver returns the records the service hands out, which have the type's fields.
6. `apps/backend/src/modules/planning/api/production-order/fields/production-order.field.resolver.ts`: the `article` field, a `@ResolveField` that reads core's `ArticleService.byIds` through `loaderFor(context, 'core.article', ...)`, imported from `../../../../core/public-api.ts`, so the articles of a list cost one query.
7. `modules/planning/contracts/src/release-production-order.ts`, exported from `src/index.ts`: the command's contract, `defineCommandContract({ name, target, fields, permission, validatable, payload })` from `@northmes/contracts`. Every file starts with `// SPDX-License-Identifier: MIT` and imports only `zod` and `@northmes/contracts`, so the web app and plugin bundles load it without Nest or React (ADR 0062).
8. `apps/backend/src/modules/planning/core/commands/release-production-order.handler.ts`: the handler, a plain object with `target`, `buildPayload` and `handle`. `buildPayload` builds what command validators get, and `handle` makes the change; both run in the transaction the bus opened, typed with the module's tables through the context annotation `{ tx }: ReleaseContext`. `release-payload.ts` holds `releasePayload`, the payload as a function of the order row.
9. `apps/backend/src/modules/planning/api/production-order/mutations/release-production-order.mutation.ts`: `defineCommand(contract, { returns, ...handler })` from `@northmes/sdk/commands`. `returns` is the entity the mutation returns. The provider adds the prefixed Mutation field and its input type to the schema: `planning.releaseProductionOrder` gives `planningReleaseProductionOrder(input: PlanningReleaseProductionOrderInput!)`. The module writes no resolver for it.
10. `apps/backend/src/modules/planning/api/production-order/production-order.module.ts` and `planning.module.ts`: the entity module imports the service modules it reads and provides the resolvers and the mutation; `PlanningModule` imports the entity modules.
11. `apps/backend/src/modules.ts`: the module's entry, `{ id: 'planning', module: PlanningModule, dependsOn: ['core'] }`, after the modules it depends on.
12. `modules/planning/contracts/package.json`, `tsconfig.json`, `tsconfig.build.json` and `LICENSE`: what a new contracts package needs. `exports["."]` names `@northmes/source` before `default`, the scripts are `lint`, `typecheck` and `build`, and the license is MIT.

The tests of the slice:

- `apps/backend/test/modules/core/article.int.test.ts` and `apps/backend/test/modules/planning/production-orders.int.test.ts`: the reads through `gqlClient`, rows at another plant, and the one query for a list's articles through `statementsDuring`.
- `apps/backend/test/modules/planning/release.int.test.ts`: the release through the GraphQL API. It checks the answer and then reads the order back through `planningProductionOrders`: the new status and version, a second release that is refused and changes nothing, and an order at another plant.
- `apps/backend/test/modules/planning/payload.test.ts`: the payload `releasePayload` builds for an order parses with the payload schema of `@northmes/planning-contracts`. It lives in the backend and not in the contracts package, because an MIT package imports no AGPL code.
- `packages/contracts/test/pure-imports.test.ts`: imports every contracts package in a fresh Node process and fails on any module of `@nestjs/*`, `react` or `react-dom` that loads.

## Commands

- `pnpm gen:migration <module> <slug>`: the migration file of a new table.
- `pnpm exec vitest run --project integration apps/backend/test/modules/planning/release.int.test.ts`: one integration file. Docker must be running.
- `pnpm exec vitest run --project unit apps/backend/test/modules/planning/payload.test.ts packages/contracts/test/pure-imports.test.ts`: the unit files of the slice.
- `pnpm --filter @northmes/backend run typecheck`: the backend package; `lint` and `build` run the same way.
- `pnpm check`: the gate before the work is handed over.

## Building a slice

1. Write the migration with `pnpm gen:migration` and add the table's columns after `version`. The trigger bumps `version`, so an update sets only the columns it changes.
2. Add the table to the module's `infrastructure/database.ts`.
3. Read through the service in `core/` and expose the read on the entity's query resolver as a root field with the module prefix. A field that points at another module's entity is a `@ResolveField` in `fields/` that reads the owner's service, imported from its `public-api.ts`, through `loaderFor`.
4. Declare the command's contract in the module's contracts package. `target: 'existing'` gives an input of `id` plus the fields, `new` an input of the client-generated `id` plus the fields, and `none` the fields alone. `permission` names the permission, `<module>.<entity>:<action>`, that the bus checks with `can()` before the version, the validators and the handler: at the target row's `scope_id` for a command with a target, and at the request's plant for any other, such as a create (ADR 0012 step 3). A command without a target that writes above the plant, such as a company role, gives its definition a `scope(input, { tx, plantId })` hook that returns the scope id it writes at, derived from server-side data such as the company of the request's plant; the bus checks the permission there instead, and `defineCommand` refuses the hook on a command with a target. A handler that also writes at a scope that neither the target nor the hook names, such as the company for a create that assigns plants (ADR 0073), calls `require(permission, scopeId)` on its `HandlerContext` (`@northmes/sdk/commands`) before it writes: the bus checks with `can()` that the principal holds the permission at that scope id, and otherwise throws `core.forbidden`, which rolls the whole command back as the permission step does. Like the permission step, such a denial writes no audit row and no `permission.denied` event until the audit trail lands (#443). Declare every permission a command checks in the module's `permissions.ts`. Boot refuses a command whose contract names no permission, or one its module does not declare; it checks only the contract's `permission`, so a permission that a handler passes to `require` is checked by `can()` at run time alone, and a name its module does not declare simply never passes. A validatable command says `validatable: true` and declares `payload`, the Zod schema of what validators get. The contract is the only place that says so: boot lets a validator on a command only when the module that lists the command's mutation defined it with a validatable contract (ADR 0017).
5. Write the handler in `core/commands/` and the mutation in `api/<entity>/mutations/` with `defineCommand`. A command on an existing entity gives `target: { entity, scopeOf, load }`. `scopeOf` reads the row's `scope_id` without a lock, and the bus checks the permission there first: row-level security limits a lock to the write scopes, so a row the principal reads but may not change gets `core.forbidden` rather than `NOT_FOUND`. `load` then reads the row, with its `scope_id` and `version`, with `forUpdate()`, and the bus checks the permission at the locked row's scope again, so the permission check, the version check, the validators and the handler judge the same row and a second run of the command waits for the first. The bus answers a missing row with Nest's `NotFoundException`, a principal without the permission with `core.forbidden` and a stale `expectedVersion` with `core.version_conflict`. For any other refusal, throw Nest's own exception from `@nestjs/common` when the client needs only the status, such as `throw new ForbiddenException(message)`. Throw a `DomainError` from `@northmes/sdk/errors` when a client reads a NorthMES code, its `details` or its `fieldErrors`, with a code of the module and an `HttpStatus`, such as `planning.production_order.not_planned` with `status: HttpStatus.PRECONDITION_FAILED` for a rule. The exception filter takes the GraphQL `extensions.code` from the status: 400 `BAD_USER_INPUT`, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`, 412 `PRECONDITION` and 503 `UNAVAILABLE`; it masks any other status as `Unexpected error.`.
6. List the mutation in the providers of the entity's Nest module.
7. Test through the GraphQL API with fixtures from `db.command`, and read the result back through a query field.

## Measured command fields

Declare exactly `value` and `unit` in the contract (ADR 0023). The SDK selects the shared GraphQL input by the full set of unit codes, in any order.

```ts
const cycleTime = z.object({
  value: z.number(),
  unit: z.enum(['SECOND', 'MINUTE', 'PIECES_PER_HOUR', 'PIECES_PER_MINUTE']),
});
const duration = z.object({ value: z.number(), unit: z.enum(['SECOND', 'MINUTE', 'HOUR']) });
```

`cycleTime` gives `CycleTimeInput!` and `duration` gives `DurationInput!`. Apply `.optional()` to the whole object to allow omission or GraphQL `null`. Both members stay required. The handler receives the entered value and unit. Convert to seconds on the server before comparing durations. For read arguments, import `CycleTimeUnit` and `DurationUnit` from `@northmes/sdk/graphql` and default to `SECOND`.

## A register with the master-data kit

A register (ADR 0022) is an entity with a code, a name, a few own fields and no state beyond archive, at the company or at a plant. Equipment groups are the reference. Hand-edited files:

1. `modules/core/contracts/src/equipment-group.ts`: `defineMasterData({ module, entity, resource, label, permission, scopes, fields, output })` from `@northmes/contracts`, with `plural`, `pluralLabel` and `article` when the defaults (an s, and the article a) read wrong. `scopes` is `['company', 'plant']`, `['company']` or `['plant']`; `fields` holds the own fields that create and update take, `output` the own fields every surface answers, and `filters` the list's filter fields, as machines in `equipment.ts` have. The plural may not be the entity, so an uncountable entity names its list, such as `EquipmentList`. It yields the contracts, the output schema, the list, the queries and the operations block.
2. `apps/backend/src/modules/core/migrations/<ts>_equipment_group.sql`: `pnpm gen:migration --register core equipment_group`, with the own columns added after `translations`.
3. `apps/backend/src/modules/core/infrastructure/database.ts`: `MasterDataTable<{ own columns }>` from `@northmes/sdk/master-data`.
4. `apps/backend/src/modules/core/api/equipment-group/types/equipment-group.type.ts`: the GraphQL object type, by hand, with the kit's fields, `scope` for a company and plant register, and the own fields. `queries/equipment-group.list.ts`: `defineList(definition.list, { node: () => Type })`.
5. `apps/backend/src/modules/core/core/equipment-group.service.ts`: `masterDataService(definition, { table, list, access: masterDataAccess, columns, write })`. `columns` maps each own output field to its column; `write.create(input, { tx, companyId, scopeId })` and `write.update(input, { tx, target })` return the own columns to write, and may be async. A register whose list declares filter fields also needs `filter(query, filters)`, which narrows the rows by the values a call set. A reference to another register's row is checked in the write hook, as `checkGroup` in `equipment.service.ts` checks a machine's group (ADR 0009). It returns `Service` and `ServiceModule`.
6. `apps/backend/src/modules/core/api/equipment-group/equipment-group.module.ts`: imports `ServiceModule` and lists `masterDataApi(service, { type, list }).providers`, the resolvers and the operations; the module joins `core.module.ts`. With filter fields, `args` is an ArgsType that extends `list.Args` with one argument per filter field, as `api/equipment/queries/equipment.list.ts` does. A field that reads another entity is a field resolver next to the providers, with a request loader on the other register's `byIds`. A plant-only register's create needs the plant, and its operations have no REST routes until `toRestRoutes` serves `/plants/{plant}/` (ADR 0064). The permission resource joins `permissions.ts` and the web's `permission-names.ts`.

For `['company']`, omit `scope` from the GraphQL type and all writes. In company settings, send `companyId` on create and as a list or get argument. At a plant the host derives the company. Both paths check writes at the company. Constrain `scope_id = company_id` in the migration. If rows serve one plant, validate that mapping in the write hooks and enforce it in row-level security, including reference reads. A list filter alone cannot protect reads by id.

The test file runs `masterDataContract(definition, { story, given, ownFields })` from `@northmes/testing`, with `givenMasterDataPlace` from `apps/backend/test/fixtures/master-data-place.ts` as `given`, plus the register's own rules. `ownFields` is the own fields every write sends, or a function of the place, such as the group a machine needs in `equipment.int.test.ts`. For a company row mapped to one plant, pass `mappedToPlantA: true` and `ownFields: async ({ plantA }) => ({ plantId: plantA })`. The suite checks that plant B cannot list or get that row. By default both plants see it. Every register also changes these hand-kept lists:

- `apps/backend/test/operations/conformance.int.test.ts`: an entry for its operations, once they have REST routes.
- `apps/backend/test/graphql/schema-sdl.test.ts` and `apps/backend/test/testing/create-test-app.int.test.ts`: its root fields.
- `apps/backend/test/modules/core/plant-free.int.test.ts`: its plant-free fields, six for a company and plant register and five for a plant-only one, whose create needs the plant.
- `apps/backend/test/modules/core/roles.int.test.ts`: its permission resource.
- `apps/docs/use/users-and-roles.mdx`: its permissions; `apps/docs/api.mdx`, Choose the plant: its fields.
- `pnpm gen`, which refreshes `schema/api.graphql` and `schema/openapi-v1.json`.

## Errors and their meaning

- `Unknown type "PlanningReleaseProductionOrderInput"`: the schema has no such mutation. The mutation is missing from the providers of the entity's Nest module, that module is missing from the imports of `<id>.module.ts`, or `createTestApp` did not boot the module.
- `lint/style/noRestrictedImports` on a file in `core/` naming `@nestjs/graphql`: a GraphQL type or decorator reached the domain code. Move the type to `api/<entity>/types/` and the GraphQL half of a command to its mutation file.
- `lint/style/noRestrictedImports` on a file in `api/` naming `@northmes/sdk/data`, `kysely`, `pg`, `infrastructure/` or `db/`: a resolver reads the database. Add a method to the service in `core/` and call it.
- `module-boundaries` in `pnpm check` naming `<file>:<line> imports ../core/...`: a module imported another module's file other than its `public-api.ts`. Export what it needs from the owner's `public-api.ts` and import that.
- `Register <module>.<Entity>: field <field> is the kit's own`: `defineMasterData` got an own field or output field named like one of the kit's (`id`, `code`, `name`, `translations`, `scope`, `companyId`, `version`, `archivedAt`, `updatedAt`, `expectedVersion`). Rename the own field.
- `ID <Module><Entity> already exists in the registry`: `defineMasterData` ran twice for one register, so its output schema registered its component twice. Define each register once, in its contracts package.
- `Register <module>.<Entity>: a write hook may not set <columns>`: a register's `write.create` or `write.update` returned a column of the kit's, such as `scope_id`, which would move the row away from the scope the bus checked. Return the own columns only.
- `Choose company: a row at a plant is made at that plant.` with `BAD_USER_INPUT` and `core.plant_scope_needs_plant` on `scope`: a create from company settings, without `x-northmes-plant`, asked for `scope: plant`.
- `Validator <name> of module <id> is on <command>, which no module declares validatable`: no booted module lists that command's mutation with a contract that says `validatable: true`. A plugin's own copy of the contract does not count.
- `Command <name>: input field <field> is unsupported.`: `defineCommand` could not generate the input type. For objects, check the shape and units under "Measured command fields". An integer field needs `z.int32()` bounds to become `Int`. A list of translations is `translations` from `@northmes/contracts`, which becomes the shared `[TranslationInput!]`. An optional string becomes a nullable `String`, and the mutation leaves out a null the client sends for it, so the contract sees the field as absent.
- `Command <name> changes an existing entity, so its definition needs target, which the command bus loads to check expectedVersion (ADR 0012)`: a command whose contract has `target: 'existing'` lacks `target: { entity, scopeOf, load }` in `defineCommand`. `scopeOf` reads the row's `scope_id` and `load` reads the row with `forUpdate()`; the bus refuses a missing row with `NotFoundException` and a stale `expectedVersion` with `core.version_conflict`, then hands the row to `buildPayload` and `handle` as `target`.
- `Command <name> is validatable, so its contract needs a payload schema (ADR 0037)`: `defineCommandContract` got `validatable: true` without `payload`.
- `Command <name> of module <id> names no permission. Its contract needs permission, ...`: boot found a command whose contract has no `permission`. TypeScript refuses this for in-repo code; a plugin in plain JavaScript reaches boot with it.
- `Command <name> of module <id> checks permission <key>, which module <id> does not declare`: add the action to the resource in the module's `permissions.ts` (or a plugin's manifest), or fix the key in the contract. `northmes migrate` writes the declared keys into `core.permission`.
- `You need <permission> at the scope of <entity> <id>` with `FORBIDDEN` and `errorCode` `core.forbidden`: the principal's role assignments grant that permission neither at the row's scope nor at a scope above it. `You need <permission> at plant <id>` is the same for a create at the request's plant, `You need <permission> at scope <id>` for the scope a scope hook returned, `<command> finds no scope to run at` a scope hook that returned none, and `The request names no plant, so <command> has no scope to run at` a create without `x-northmes-plant`. The transaction rolled back before the validators and the handler ran.
- `Invalid input for planning.releaseProductionOrder: id: Invalid UUID` with `BAD_USER_INPUT`: the input failed the contract, and the bus never ran the command.
- `Production order <id> was not found` with `NOT_FOUND` and no `errorCode`: no order with that id is at the request's plant, or the request named no plant in `x-northmes-plant`, so it reads nothing. Row-level security hides an order outside the principal's read scopes, such as one at a sibling plant, so it reads as missing. An order the principal reads but has no permission for gets `core.forbidden` instead.
- `Production order <number> is released, and only a planned order can be released` with `PRECONDITION` and `errorCode` `planning.production_order.not_planned`: the transaction rolled back, and the order keeps its status and version.
- `core.validator_contract_mismatch` with `PRECONDITION`: the payload from `buildPayload` does not parse with a validator's copy of the payload schema. Change the payload and its schema together; `payload.test.ts` shows the drift on the owner's side.
- `core.command_rejected` with `PRECONDITION`: a validator vetoed. `details.rejectedBy` names its module, and the message is the validator's.
- `Unexpected error.` with `INTERNAL_SERVER_ERROR`: the command threw a plain `Error`, such as Kysely's `NoResultError` from `executeTakeFirstOrThrow()` on a row the scopes hide, or an `HttpException` of a status the filter has no code for, such as 500. Throw `NotFoundException` for a hidden row.
- `Argument of type 'string' is not assignable to parameter of type 'TableExpressionOrList<unknown, never>'` from `tsc` in a handler: the bus types its transaction without tables. Annotate the context parameter with the module's table types, as `{ tx }: ReleaseContext` does.
- `pure-imports.test.ts` lists URLs under `node_modules/@nestjs/`, `react/` or `react-dom/`: a contracts package loads server or web code, itself or through a dependency. Move that code out of the contracts package.
- `pure-imports.test.ts` fails with `ERR_MODULE_NOT_FOUND` naming a `src/index.ts`: the `@northmes/source` entry in a contracts package's `exports["."]` names a file that does not exist.
