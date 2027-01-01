// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import type { EventContract } from '@northmes/contracts';
import type {
  Command,
  CommandBus,
  PublishedEntity,
  TargetRow,
  Validator,
  ValidatorVerdict,
} from '@northmes/sdk/commands';
import type { ScopedDatabase } from '@northmes/sdk/data';
import { DomainError, toDomainError } from '@northmes/sdk/errors';
import { sql, type Transaction } from 'kysely';
import { currentCorrelationId } from '../correlation.ts';
import { can, canOpen, inCompanies } from '../modules/core/core/access/access.ts';
import { CreatePersonalDashboardTabCommand } from '../modules/core/core/commands/create-personal-dashboard-tab.handler.ts';
import { currentPrincipal, type Principal, runAs } from '../principal.ts';

/** A command validator, with the id of the module whose server code registered it. */
export interface RegisteredValidator {
  readonly module: string;
  readonly validator: Validator;
}

export interface CommandBusOptions {
  /** The ids of the catalog's modules in boot order. */
  readonly modules: readonly string[];
  /** Every validator of the catalog's modules, in any order. */
  readonly validators: readonly RegisteredValidator[];
}

/**
 * A validator's veto (ADR 0012): core.command_rejected, whose details name the module that vetoed
 * in rejectedBy, with the message the validator gave.
 */
export class CommandRejected extends DomainError {
  constructor(rejectedBy: string, message: string) {
    super({
      code: 'core.command_rejected',
      status: HttpStatus.PRECONDITION_FAILED,
      message,
      details: { rejectedBy },
    });
  }
}

/**
 * The time limit of a validator that declares none, in milliseconds. Until owners declare a limit
 * per command, it is also the longest limit a validator may declare: discoverValidators refuses a
 * longer one at boot (ADR 0012 step 6).
 */
export const DEFAULT_VALIDATOR_TIMEOUT_MS = 2_000;

/**
 * A validator that threw or did not answer within its time limit (ADR 0037). The command fails
 * closed, and the client reads only "Unexpected error.". The cause is what the validator threw, or
 * an error that names the validator and the limit it missed, for the server's log.
 */
export class ValidatorFailed extends Error {
  constructor(cause: unknown) {
    super('Unexpected error.', { cause });
    this.name = 'ValidatorFailed';
  }
}

/**
 * Freezes a value and every object and array in it, so a validator that assigns to its payload
 * throws instead of changing it (ADR 0037).
 */
function deepFreeze<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const property of Object.values(value)) deepFreeze(property);
  }
  return value;
}

/**
 * Runs a validator's check within its time limit. A check that throws or has not answered by then
 * throws ValidatorFailed.
 */
async function checkWithinLimit(
  { module, validator }: RegisteredValidator,
  payload: unknown,
): Promise<ValidatorVerdict> {
  const limit = validator.timeoutMs ?? DEFAULT_VALIDATOR_TIMEOUT_MS;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `Validator ${validator.name} of module ${module} did not answer within ${limit} ms`,
          ),
        ),
      limit,
    );
  });
  try {
    return await Promise.race([validator.check(payload), timeout]);
  } catch (error) {
    throw new ValidatorFailed(error);
  } finally {
    clearTimeout(timer);
  }
}

/** What the bus reads of the input of a command on an existing entity (ADR 0017). */
interface ExistingInput {
  readonly id: string;
  readonly expectedVersion: number;
}

/** The refusal of a command whose permission the principal does not hold where it runs. */
function forbidden(message: string): DomainError {
  return new DomainError({ code: 'core.forbidden', status: HttpStatus.FORBIDDEN, message });
}

/** The answer to a command on a row that is not at the principal's scopes, or does not exist. */
function notFound(entity: string, id: string): NotFoundException {
  return new NotFoundException(`${entity} ${id} was not found`);
}

/** core.forbidden when the principal does not hold `permission` at the scope of row `id`. */
function authorizeAtRow(
  principal: Principal,
  permission: string,
  row: { readonly entity: string; readonly id: string; readonly scopeId: string },
): void {
  if (!can(principal, permission, row.scopeId)) {
    throw forbidden(`You need ${permission} at the scope of ${row.entity} ${row.id}`);
  }
}

/**
 * The locked row of a command whose target names an owner, when the owner is the principal's own
 * user: the bus runs the command on it without the contract's permission (ADR 0078). undefined for
 * a target without ownerOf, a principal without a user id, a row it does not find, and a row of no
 * one or of another user, which the permission step then judges.
 */
async function ownRow<Input, Result, Target extends TargetRow | undefined>(
  command: Command<Input, Result, Target>,
  id: string,
  principal: Principal,
  context: { readonly tx: Transaction<unknown>; readonly plantId: string | undefined },
): Promise<Target | undefined> {
  const ownerOf = command.target?.ownerOf;
  if (!command.target || !ownerOf) return undefined;
  // Fails closed: an empty user id, or a row without an owner, is never the principal's own.
  if (principal.userId === '') return undefined;
  const row = await command.target.load(id, context);
  return row !== undefined && ownerOf(row) === principal.userId ? row : undefined;
}

/**
 * The permission step (ADR 0010, ADR 0012 step 3), with the load of the target. The principal must
 * hold the contract's permission at the scope of the row the command changes. For a command
 * without a target, such as a create, the scope is the one its scope hook returns, or else the
 * plant the request names, where the handler writes. Anything else is core.forbidden: a run without
 * a principal, a scope hook that finds no scope, a command without a scope hook from a request
 * without a plant, and a principal whose role assignments do not grant the permission there or at
 * a scope above it.
 *
 * For a command on an existing entity, the bus checks the scope that target.scopeOf reads before
 * target.load locks the row. Row-level security limits the lock to the write scopes, so a row that
 * the principal reads but may not change would otherwise answer NOT_FOUND. A row that scopeOf reads
 * and the lock does not find is core.forbidden too: the principal holds the permission at its
 * scope, but the request's plant does not write there. The bus checks the locked row's scope
 * again, which catches a row that moved in between. A row outside the principal's read scopes is
 * NotFoundException, like one that does not exist. A command without a target gets undefined.
 */
async function authorizeAndLoad<Input, Result, Target extends TargetRow | undefined>(
  command: Command<Input, Result, Target>,
  input: Input,
  principal: Principal | null,
  context: { readonly tx: Transaction<unknown>; readonly plantId: string | undefined },
): Promise<Target | undefined> {
  const { name, permission } = command.contract;
  if (!principal) {
    throw forbidden(`${name} runs only for a signed-in user`);
  }
  if (command.target) {
    const { entity, scopeOf, load } = command.target;
    const { id } = input as ExistingInput;
    const scopeId = await scopeOf(id, context);
    if (scopeId === undefined) throw notFound(entity, id);
    const own = await ownRow(command, id, principal, context);
    if (own) return own;
    authorizeAtRow(principal, permission, { entity, id, scopeId });
    const row = await load(id, context);
    // scopeOf read the row, so the lock found it outside the request's write scopes: a principal
    // who holds the permission at another plant than the request's (ADR 0008).
    if (!row) {
      throw forbidden(
        `${entity} ${id} is changed at scope ${scopeId}, which this request does not write; open that plant or company settings`,
      );
    }
    authorizeAtRow(principal, permission, { entity, id, scopeId: row.scope_id });
    return row;
  }
  if (command.scope) {
    const scopeId = await command.scope(input, context);
    if (scopeId === undefined) throw forbidden(`${name} finds no scope to run at`);
    if (!can(principal, permission, scopeId)) {
      throw forbidden(`You need ${permission} at scope ${scopeId}`);
    }
    return undefined;
  }
  const { plantId } = principal;
  if (!plantId) {
    throw forbidden(`The request names no plant, so ${name} has no scope to run at`);
  }
  // There is no row yet for ownerOf (ADR 0078). Only this registered command derives
  // both owner and company from the request. A matching name or contract is insufficient.
  if (Object.is(command, CreatePersonalDashboardTabCommand.command)) {
    if (!principal.userId || principal.type === 'integration' || !canOpen(principal, plantId)) {
      throw forbidden('A personal dashboard requires a signed-in user with access to this plant.');
    }
    return undefined;
  }
  if (!can(principal, permission, plantId)) {
    throw forbidden(`You need ${permission} at plant ${plantId}`);
  }
  return undefined;
}

/**
 * The version step (ADR 0012 step 5): core.version_conflict when the target's version is not the
 * input's expectedVersion.
 */
function checkVersion<Input, Result, Target extends TargetRow | undefined>(
  command: Command<Input, Result, Target>,
  input: Input,
  target: TargetRow | undefined,
): void {
  if (!command.target || !target) return;
  const { id, expectedVersion } = input as ExistingInput;
  if (target.version !== expectedVersion) {
    throw new DomainError({
      code: 'core.version_conflict',
      status: HttpStatus.CONFLICT,
      message: `${command.target.entity} ${id} is at version ${target.version}, and the change was made on version ${expectedVersion}`,
    });
  }
}

/**
 * Writes one event to core.event in the command's transaction, with the acting principal, command
 * and request ID when available (ADR 0014). The data must match the event's contract; a mismatch
 * is a bug in the handler and rolls the command back. The sequencer gives it its position after
 * the command commits.
 */
async function publishEvent(
  tx: Transaction<unknown>,
  command: string,
  principal: Principal | null,
  event: EventContract,
  entity: PublishedEntity,
  data: unknown,
): Promise<void> {
  const parsed = event.data.parse(data);
  const context = {
    actor: principal?.userId ?? null,
    principal_type: principal ? (principal.type ?? 'user') : null,
    credential_id: principal?.type === 'integration' ? principal.credentialId : undefined,
    command,
    correlation_id: currentCorrelationId(),
  };
  await sql`insert into core.event
      (id, event, schema_version, entity_type, entity_id, entity_version, scope_id, data, context)
    values (uuidv7(), ${event.name}, ${event.version}, ${event.entity}, ${entity.id},
      ${entity.version}, ${entity.scopeId}, ${JSON.stringify(parsed)}::jsonb,
      ${JSON.stringify(context)}::jsonb)`.execute(tx);
}

/**
 * Compares validator names by character code. localeCompare would follow the machine's locale, and
 * the order of validators must be the same on every machine.
 */
function compareNames(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * The validators of each command by command name, in catalog order of their modules and then by
 * name (ADR 0012).
 */
function validatorsByCommand({
  modules,
  validators,
}: CommandBusOptions): Map<string, RegisteredValidator[]> {
  const position = (module: string) => modules.indexOf(module);
  const ordered = [...validators].sort(
    (a, b) =>
      position(a.module) - position(b.module) || compareNames(a.validator.name, b.validator.name),
  );
  const byCommand = new Map<string, RegisteredValidator[]>();
  for (const registered of ordered) {
    const { name } = registered.validator.contract;
    byCommand.set(name, [...(byCommand.get(name) ?? []), registered]);
  }
  return byCommand;
}

/**
 * The principal a command runs its transaction as. A command from company settings, a request
 * without a plant, reads and writes in the companies where the principal holds the command's
 * permission at the company node, their nodes and their plants (ADR 0066), and only in the company
 * the principal acts at when it names one (ADR 0073); a request at a plant keeps its scope sets.
 */
function inSettings(principal: Principal | null, permission: string): Principal | null {
  if (!principal || principal.plantId !== undefined) return principal;
  const { companyId } = principal;
  return {
    ...principal,
    ...inCompanies(
      principal,
      (company) =>
        (companyId === undefined || company === companyId) && can(principal, permission, company),
    ),
  };
}

/**
 * The command bus of the host. It runs each command in one ScopedDatabase transaction: it checks
 * the contract's permission at the scope of the row a command on an existing entity changes, before
 * and after it locks the row, or at the scope a command without a target names or the request's
 * plant, and checks the target's version; for a command with validators it builds the payload,
 * parses it with each validator's copy of the owner's contract and runs the validators, each on its
 * own frozen copy and within its time limit; then it runs the handler (ADR 0012, ADR 0037). The first refusal, veto, throw or missed limit
 * rejects the command, and the transaction rolls back.
 */
export class CommandBusImpl implements CommandBus {
  readonly #database: ScopedDatabase<unknown>;
  readonly #validators: Map<string, RegisteredValidator[]>;

  constructor(database: ScopedDatabase<unknown>, options: CommandBusOptions) {
    this.#database = database;
    this.#validators = validatorsByCommand(options);
  }

  run<Input, Result, Target extends TargetRow | undefined>(
    command: Command<Input, Result, Target>,
    input: Input,
  ): Promise<Result> {
    const { name } = command.contract;
    const validators = this.#validators.get(name) ?? [];
    const principal = currentPrincipal();
    return runAs(inSettings(principal, command.contract.permission), () =>
      this.#run(command, input, principal, validators),
    );
  }

  /** The steps of run in one transaction, which reads with the running principal's scope sets. */
  #run<Input, Result, Target extends TargetRow | undefined>(
    command: Command<Input, Result, Target>,
    input: Input,
    principal: Principal | null,
    validators: readonly RegisteredValidator[],
  ): Promise<Result> {
    const { name } = command.contract;
    return this.#transaction(async (tx) => {
      const plantId = principal?.plantId;
      // A command without a target gets undefined, which its Target type then is.
      const target = (await authorizeAndLoad(command, input, principal, { tx, plantId })) as Target;
      checkVersion(command, input, target);
      const context = {
        tx,
        plantId,
        target,
        require: (permission: string, scopeId: string) => {
          // authorizeAndLoad refused a run without a principal before the handler can call it.
          if (!principal || !can(principal, permission, scopeId)) {
            throw forbidden(`You need ${permission} at scope ${scopeId}`);
          }
        },
        publish: (event: EventContract, entity: PublishedEntity, data: unknown) =>
          publishEvent(tx, name, principal, event, entity, data),
      };
      if (validators.length > 0) {
        const payload = await command.buildPayload?.(input, context);
        for (const registered of validators) {
          const { module, validator } = registered;
          const parsed = validator.contract.payload.safeParse(payload);
          if (!parsed.success) {
            throw new DomainError({
              code: 'core.validator_contract_mismatch',
              status: HttpStatus.PRECONDITION_FAILED,
              message: `The payload of ${name} does not match the contract that validator ${validator.name} of module ${module} was built with`,
            });
          }
          const verdict = await checkWithinLimit(registered, deepFreeze(parsed.data));
          if (verdict.verdict === 'veto') throw new CommandRejected(module, verdict.message);
        }
      }
      return command.handle(input, context);
    });
  }

  /**
   * Runs fn in one ScopedDatabase transaction. A database error, also one from the commit, reaches
   * the caller as the DomainError toDomainError maps it to (ADR 0012).
   */
  async #transaction<Result>(fn: (tx: Transaction<unknown>) => Promise<Result>): Promise<Result> {
    try {
      return await this.#database.transaction(fn);
    } catch (error) {
      throw toDomainError(error);
    }
  }
}
