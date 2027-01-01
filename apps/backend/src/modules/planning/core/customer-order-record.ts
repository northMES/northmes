// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { sql } from 'kysely';
export const headerColumns = [
  'id',
  'number',
  'version',
  'customer_id as customerId',
  'customer_own_number as customerOwnNumber',
] as const;

export const lineColumns = [
  'id',
  'version',
  'customer_order_id as customerOrderId',
  'line_number as lineNumber',
  'article_id as articleId',
  'stock_unit as stockUnit',
  'quantity',
  'allocated_quantity as allocatedQuantity',
  sql<string>`to_char(expected_delivery_date,'YYYY-MM-DD')`.as('expectedDeliveryDate'),
  sql<string | null>`nullif(scope_id,company_id)`.as('deliveringPlantId'),
] as const;
