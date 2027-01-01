// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { DomainError } from '@northmes/sdk/errors';
import { z } from 'zod';
import { readIn, requestScope } from '../../core/public-api.ts';
import {
  type DemandArgs,
  demandList,
  type HeaderArgs,
  headerList,
  type LineArgs,
  lineList,
} from '../api/customer-order/queries/customer-order.list.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { headerColumns, lineColumns } from './customer-order-record.ts';

const lineFilters = z.object({
  customerOrderId: z.uuid().nullish(),
  articleId: z.uuid().nullish(),
  customerId: z.uuid().nullish(),
  outstandingOnly: z.boolean().optional(),
});

function invalidQuery(code: string, message: string, fields: string | z.ZodError) {
  const paths =
    typeof fields === 'string' ? [[fields]] : fields.issues.map(({ path }) => path.map(String));
  return new DomainError({
    code,
    status: HttpStatus.BAD_REQUEST,
    message,
    fieldErrors: paths.map((path) => ({ path, code, message })),
  });
}

function readOrders() {
  const { companyId, plantId } = requestScope('planning.customerOrder:read');
  if (!plantId)
    throw new DomainError({
      code: 'planning.plant_required',
      status: HttpStatus.BAD_REQUEST,
      message: 'Choose a plant.',
    });
  return { companyId, plantId };
}

@Injectable()
export class CustomerOrderService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<PlanningDatabase>) {}

  async byIds(ids: readonly string[]) {
    const { companyId } = readOrders();
    const rows = await this.db.transaction((tx) =>
      tx
        .selectFrom('planning.customer_order')
        .select(headerColumns)
        .where('scope_id', '=', companyId)
        .where('id', 'in', ids)
        .execute(),
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => byId.get(id) ?? null);
  }

  header(id: string) {
    const { companyId } = readOrders();
    if (!z.uuid().safeParse(id).success)
      throw invalidQuery('planning.invalid_customer_order_id', 'Choose a customer order.', 'id');
    return this.companyHeader(id, companyId);
  }
  async companyHeader(id: string, companyId: string) {
    const scope = requestScope('planning.customerOrder:read', companyId);
    const header = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.customer_order')
          .select(headerColumns)
          .where('scope_id', '=', companyId)
          .where('id', '=', id)
          .executeTakeFirst(),
      ),
    );
    return header && !scope.plantId ? { ...header, authorizedCompanyId: companyId } : header;
  }
  headers(args: HeaderArgs, customerId?: string | null) {
    const { companyId } = readOrders();
    if (!z.uuid().nullish().safeParse(customerId).success)
      throw invalidQuery('planning.invalid_customer_id', 'Choose a valid customer.', 'customerId');
    return headerList.page(
      this.db,
      (tx) => {
        const rows = tx
          .selectFrom('planning.customer_order')
          .select(headerColumns)
          .where('scope_id', '=', companyId);
        return customerId ? rows.where('customer_id', '=', customerId) : rows;
      },
      args,
    );
  }

  line(id: string) {
    const { companyId } = readOrders();
    if (!z.uuid().safeParse(id).success)
      throw invalidQuery(
        'planning.invalid_customer_order_line_id',
        'Choose a customer order line.',
        'id',
      );
    return this.db.transaction((tx) =>
      tx
        .selectFrom('planning.customer_order_line')
        .select(lineColumns)
        .where('company_id', '=', companyId)
        .where('id', '=', id)
        .executeTakeFirst(),
    );
  }

  lines(args: LineArgs, filters: z.input<typeof lineFilters>) {
    const { companyId } = readOrders();
    const parsed = lineFilters.safeParse(filters);
    if (!parsed.success)
      throw invalidQuery(
        'planning.invalid_customer_order_filters',
        'Choose valid customer order filters.',
        parsed.error,
      );
    return lineList.page(
      this.db,
      (tx) => {
        let rows = tx
          .selectFrom('planning.customer_order_line_detail')
          .select(lineColumns)
          .where('company_id', '=', companyId);
        if (filters.customerOrderId)
          rows = rows.where('customer_order_id', '=', filters.customerOrderId);
        if (filters.articleId) rows = rows.where('article_id', '=', filters.articleId);
        if (filters.customerId) rows = rows.where('customer_id', '=', filters.customerId);
        if (filters.outstandingOnly) rows = rows.whereRef('allocated_quantity', '<', 'quantity');
        return rows;
      },
      args,
    );
  }

  demands(
    productionOrderId: string | null | undefined,
    customerOrderLineId: string | null | undefined,
    args: DemandArgs,
  ) {
    const { plantId } = readOrders();
    requestScope('planning.productionOrder:read');
    const filters = z.object({
      productionOrderId: z.uuid().nullish(),
      customerOrderLineId: z.uuid().nullish(),
    });
    const parsed = filters.safeParse({ productionOrderId, customerOrderLineId });
    if (!parsed.success)
      throw invalidQuery(
        'planning.invalid_demand_filters',
        'Choose a valid order or line.',
        parsed.error,
      );
    return demandList.page(
      this.db,
      (tx) => {
        let rows = tx
          .selectFrom('planning.demand_detail')
          .select([
            'id',
            'version',
            'quantity',
            'production_order_id as productionOrderId',
            'production_order_number as productionOrderNumber',
            'production_order_version as productionOrderVersion',
            'customer_order_line_id as customerOrderLineId',
            'line_version as lineVersion',
            'line_number as lineNumber',
            'customer_order_id as customerOrderId',
            'customer_order_number as customerOrderNumber',
            'customer_id as customerId',
            'article_id as articleId',
          ])
          .where('scope_id', '=', plantId);
        if (productionOrderId) rows = rows.where('production_order_id', '=', productionOrderId);
        if (customerOrderLineId)
          rows = rows.where('customer_order_line_id', '=', customerOrderLineId);
        return rows;
      },
      args,
    );
  }
}
