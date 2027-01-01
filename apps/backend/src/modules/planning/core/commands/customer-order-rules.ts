// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { customerOrderLineChanged } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql, type Transaction } from 'kysely';
import type { PlanningDatabase } from '../../infrastructure/database.ts';

export type OrderContext<T = undefined> = Pick<HandlerContext, 'require' | 'publish'> & {
  tx: Transaction<PlanningDatabase>;
  plantId: string | undefined;
  target: T;
};

// A plant-only planner can read a company line but RLS will not let them take
// FOR UPDATE on it. All line writers take the same lock before reading its version.
export async function lockLine(tx: Transaction<PlanningDatabase>, id: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`planning.customerOrderLine:${id.toLowerCase()}`},0))`.execute(
    tx,
  );
}

export function incompatibleDemand(message: string) {
  return new DomainError({
    code: 'planning.incompatible_demand',
    status: HttpStatus.PRECONDITION_FAILED,
    message,
  });
}

export type LineContext = OrderContext<
  Selectable<PlanningDatabase['planning.customer_order_line']>
>;
export async function loadLine(id: string, { tx }: Pick<OrderContext, 'tx'>) {
  await lockLine(tx, id);
  return tx
    .selectFrom('planning.customer_order_line')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
}

export function publishLine(
  publish: OrderContext['publish'],
  scopeId: string,
  line: { id: string; version: number; customerOrderId: string },
) {
  return publish(
    customerOrderLineChanged,
    { id: line.id, version: line.version, scopeId },
    { customerOrderId: line.customerOrderId },
  );
}
