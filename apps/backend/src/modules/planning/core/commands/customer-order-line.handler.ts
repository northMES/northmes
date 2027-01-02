// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import type {
  createCustomerOrderLine,
  updateCustomerOrderLine,
} from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { lockArticleForPlanning, requestScope } from '../../../core/public-api.ts';
import { lineColumns } from '../customer-order-record.ts';
import { orderCompany } from './customer-order.handler.ts';
import {
  incompatibleDemand,
  type LineContext,
  loadLine,
  type OrderContext,
  publishLine,
} from './customer-order-rules.ts';

type Create = z.output<typeof createCustomerOrderLine.input>;
type Update = z.output<typeof updateCustomerOrderLine.input>;
function values(input: Create | Update) {
  return {
    article_id: input.articleId.toLowerCase(),
    quantity: input.quantity,
    expected_delivery_date: sql<Date>`${input.expectedDeliveryDate}::date`,
  };
}

export const createCustomerOrderLineHandler = {
  scope: orderCompany,
  async handle(input: Create, { tx, publish }: OrderContext) {
    const company = await orderCompany();
    requestScope('core.article:read');
    const header = await tx
      .selectFrom('planning.customer_order')
      .select('id')
      .where('scope_id', '=', company)
      .where('id', '=', input.customerOrderId)
      .executeTakeFirst();
    if (!header) throw new NotFoundException('Customer order not found.');
    const unit = await lockArticleForPlanning(tx, undefined, input.articleId);
    const created = await tx
      .insertInto('planning.customer_order_line')
      .values({
        id: input.id,
        company_id: company,
        scope_id: company,
        customer_order_id: header.id,
        line_number: input.lineNumber,
        ...values(input),
        stock_unit: unit,
      })
      .onConflict((c) => c.doNothing())
      .returning(lineColumns)
      .executeTakeFirst();
    if (!created) {
      const current = await tx
        .selectFrom('planning.customer_order_line')
        .select(lineColumns)
        .where('id', '=', input.id)
        .where('customer_order_id', '=', header.id)
        .where('line_number', '=', input.lineNumber)
        .where('article_id', '=', input.articleId)
        .where('quantity', '=', input.quantity)
        .where('expected_delivery_date', '=', values(input).expected_delivery_date)
        .executeTakeFirst();
      if (current) return current;
      throw new DomainError({
        code: 'planning.customer_order_line_conflict',
        status: HttpStatus.CONFLICT,
        message: 'Customer order line ID or number already in use.',
      });
    }
    await publishLine(publish, company, created);
    return created;
  },
};

export const updateCustomerOrderLineHandler = {
  target: {
    entity: 'Customer order line',
    async scopeOf(id: string, { tx }: Pick<OrderContext, 'tx'>) {
      requestScope('core.article:read');
      return (
        await tx
          .selectFrom('planning.customer_order_line')
          .select('scope_id')
          .where('company_id', '=', await orderCompany())
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id;
    },
    load: loadLine,
  },
  async handle(input: Update, { tx, publish, target, require }: LineContext) {
    // A concurrent reassignment can change the scope while the command waits for the line.
    require('planning.customerOrder:update', target.scope_id);
    const changed = input.articleId.toLowerCase() !== target.article_id;
    const compatible = await tx
      .selectFrom('planning.customer_order_line')
      .select('id')
      .where('id', '=', target.id)
      .where('allocated_quantity', '<=', changed ? '0' : input.quantity)
      .executeTakeFirst();
    if (!compatible)
      throw incompatibleDemand(
        'Remove conflicting allocations before changing the article or reducing quantity.',
      );
    const plant = target.scope_id === target.company_id ? undefined : target.scope_id;
    const unit = changed
      ? await lockArticleForPlanning(tx, plant, input.articleId)
      : target.stock_unit;
    const line = await tx
      .updateTable('planning.customer_order_line')
      .set({ ...values(input), stock_unit: unit })
      .where('id', '=', target.id)
      .returning(lineColumns)
      .executeTakeFirstOrThrow();
    await publishLine(publish, target.scope_id, line);
    return line;
  },
};
