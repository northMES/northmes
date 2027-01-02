// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import {
  type createCustomerOrder,
  customerOrderChanged,
  type updateCustomerOrder,
} from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { lockCustomerForOrder, requestScope } from '../../../core/public-api.ts';
import type { PlanningDatabase } from '../../infrastructure/database.ts';
import { headerColumns } from '../customer-order-record.ts';
import type { OrderContext } from './customer-order-rules.ts';

type Header = Selectable<PlanningDatabase['planning.customer_order']>;
type Create = z.output<typeof createCustomerOrder.input>;
type Update = z.output<typeof updateCustomerOrder.input>;

export async function orderCompany() {
  return requestScope('planning.customerOrder:read').companyId;
}

function header(input: Create | Update) {
  return {
    number: input.number,
    customer_id: input.customerId.toLowerCase(),
    customer_own_number: input.customerOwnNumber ?? null,
  };
}

async function reserveNumber(tx: OrderContext['tx'], company: string, input: Create | Update) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`planning.customerOrder:${company}:${input.number.toLowerCase()}`},0))`.execute(
    tx,
  );
  const clash = await tx
    .selectFrom('planning.customer_order')
    .select('id')
    .where('scope_id', '=', company)
    .where(sql<boolean>`lower(number)=lower(${input.number})`)
    .where('id', '!=', input.id)
    .executeTakeFirst();
  if (clash) {
    const code = 'planning.customer_order_number_taken';
    const message = 'Customer order number already in use.';
    throw new DomainError({
      code,
      message,
      status: HttpStatus.CONFLICT,
      fieldErrors: [{ path: ['number'], code, message }],
    });
  }
}

export const createCustomerOrderHandler = {
  scope: orderCompany,
  async handle(input: Create, { tx, publish }: OrderContext) {
    const company = await orderCompany();
    requestScope('core.customer:read');
    await reserveNumber(tx, company, input);
    const values = header(input);
    await lockCustomerForOrder(tx, company, input.customerId);
    const created = await tx
      .insertInto('planning.customer_order')
      .values({ id: input.id, scope_id: company, ...values })
      .onConflict((c) => c.doNothing())
      .returning(headerColumns)
      .executeTakeFirst();
    if (!created) {
      const current = await tx
        .selectFrom('planning.customer_order')
        .select(headerColumns)
        .where('scope_id', '=', company)
        .where('id', '=', input.id)
        .executeTakeFirst();
      if (
        current &&
        current.customerId === values.customer_id &&
        current.number === values.number &&
        current.customerOwnNumber === values.customer_own_number
      )
        return current;
      throw new DomainError({
        code: 'planning.customer_order_conflict',
        status: HttpStatus.CONFLICT,
        message: 'Customer order ID or number already in use.',
      });
    }
    await publish(
      customerOrderChanged,
      { id: created.id, version: created.version, scopeId: company },
      { customerId: created.customerId },
    );
    return created;
  },
};

export const updateCustomerOrderHandler = {
  target: {
    entity: 'Customer order',
    async scopeOf(id: string, { tx }: Pick<OrderContext, 'tx'>) {
      requestScope('core.customer:read');
      return (
        await tx
          .selectFrom('planning.customer_order')
          .select('scope_id')
          .where('scope_id', '=', await orderCompany())
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id;
    },
    load: (id: string, { tx }: Pick<OrderContext, 'tx'>) =>
      tx
        .selectFrom('planning.customer_order')
        .selectAll()
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst(),
  },
  async handle(input: Update, { tx, publish, target }: OrderContext<Header>) {
    const company = target.scope_id;
    const values = header(input);
    await reserveNumber(tx, company, input);
    if (values.customer_id !== target.customer_id)
      await lockCustomerForOrder(tx, company, input.customerId);
    const order = await tx
      .updateTable('planning.customer_order')
      .set(values)
      .where('id', '=', target.id)
      .returning(headerColumns)
      .executeTakeFirstOrThrow();
    await publish(
      customerOrderChanged,
      { id: order.id, version: order.version, scopeId: company },
      { customerId: order.customerId },
    );
    return order;
  },
};
