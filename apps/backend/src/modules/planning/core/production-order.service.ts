// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { StockUnitCode } from '@northmes/contracts';
import { DATABASE } from '@northmes/sdk/data';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import { z } from 'zod';
import type { SnapshotDatabase } from '../../../db/scoped-database.ts';
import { materialCodes, readIn, requestScope } from '../../core/public-api.ts';
import {
  type OperationMaterialsArgs,
  type OrderMaterialArgs,
  operationMaterialsList,
  orderMaterialList,
} from '../api/production-order/queries/operation-materials.list.ts';
import {
  type OrderLinkArgs,
  orderLinkList,
} from '../api/production-order/queries/order-link.list.ts';
import {
  type ProductionOrderArgs,
  productionOrderList,
} from '../api/production-order/queries/production-order.list.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import type { DraftTx } from './draft.service.ts';
import { invalidInput, plantRequired } from './input-error.ts';
import { lateFactsForOrders } from './late-facts.ts';
import { operationWaits } from './operation-waits.ts';

function materialLimit() {
  return new DomainError({
    code: 'planning.material_limit',
    status: HttpStatus.BAD_REQUEST,
    message:
      'Choose a limit of 1 to 100 that fits all active lines or page them with planningOrderMaterialLines.',
  });
}

export function materialScope() {
  const scope = requestScope('planning.productionOrder:read');
  requestScope('core.article:read');
  requestScope('core.warehouse:read');
  return scope;
}

/** Where a production order stands. */
export type ProductionOrderStatus = 'planned' | 'released';

/** A production order as planning's service hands it out. */
export interface ProductionOrderRecord {
  readonly parentOrderId: string | null;
  readonly id: string;
  readonly number: string;
  /** The id of core's article the order makes. */
  readonly articleId: string;
  /** The numeric(18,6) quantity as decimal text, such as 12.500000. */
  readonly quantity: string;
  readonly stockUnit: StockUnitCode | null;
  readonly deadlineDate: string | null;
  readonly deadlineTime: string | null;
  readonly priority: number | null;
  readonly manualStockOrder: boolean;
  readonly status: ProductionOrderStatus;
  readonly routingSnapshotStatus: 'pending' | 'recorded' | 'missing';
  /** Grows by one with every change to the order. */
  readonly version: number;
}

/** The columns of planning.production_order that make a ProductionOrderRecord. */
export const recordColumns = [
  'parent_order_id as parentOrderId',
  'id',
  'number',
  'article_id as articleId',
  'quantity',
  'stock_unit as stockUnit',
  // Keep the plant's local calendar values out of the server's time zone.
  sql<string | null>`to_char(deadline_date, 'YYYY-MM-DD')`.as('deadlineDate'),
  sql<string | null>`to_char(deadline_time, 'HH24:MI')`.as('deadlineTime'),
  'priority',
  // Only createProductionOrder records the required original date, even after deadline removal.
  sql<boolean>`creation_deadline_date is not null`.as('manualStockOrder'),
  'status',
  'version',
  sql<ProductionOrderRecord['routingSnapshotStatus']>`case
    when status = 'planned' then 'pending'
    when exists (select 1 from planning.production_order_operation op
                  where op.production_order_id = production_order.id) then 'recorded'
    else 'missing' end`.as('routingSnapshotStatus'),
] as const;

/**
 * Reads production orders through the ScopedDatabase, so a caller sees only the orders at the
 * scopes of the principal it runs as, and only when it holds planning.productionOrder:read there.
 */
@Injectable()
export class ProductionOrderService {
  constructor(@Inject(DATABASE) private readonly db: SnapshotDatabase<PlanningDatabase>) {}

  links(orderId: string, parents: boolean, args: OrderLinkArgs) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    const validOrder = z.uuid().safeParse(orderId).success;
    const validDirection = z.boolean().safeParse(parents).success;
    if (!plant || !validOrder || !validDirection)
      throw invalidInput(
        'planning.production_order.invalid_links_query',
        'Choose a plant and a valid production order.',
        plant ? (validOrder ? 'parents' : 'orderId') : undefined,
      );
    return readIn(scope, () =>
      orderLinkList.page(
        this.db,
        (tx) => {
          const orders = tx
            .selectFrom('planning.production_order')
            .select(recordColumns)
            .where('scope_id', '=', plant);
          if (!parents) return orders.where('parent_order_id', '=', orderId);
          // Exclude the whole subtree before applying search and pagination. The command
          // checks again under the plant lock, since a planner can change links meanwhile.
          return orders.where(sql<boolean>`exists (
            select 1 from planning.production_order target
            where target.id=${orderId} and target.scope_id=${plant}
          ) and id not in (
            with recursive descendants as (
              select id from planning.production_order where id=${orderId} and scope_id=${plant}
              union
              select child.id from planning.production_order child
              join descendants d on d.id=child.parent_order_id where child.scope_id=${plant}
            )
            select id from descendants
            union all
            select parent_order_id from planning.production_order
            where id=${orderId} and scope_id=${plant} and parent_order_id is not null
          )`);
        },
        args,
      ),
    );
  }

  async materials(orderId: string, args: OperationMaterialsArgs) {
    const scope = materialScope();
    const { plantId } = scope;
    if (!plantId || !z.uuid().safeParse(orderId).success)
      throw invalidInput(
        'planning.material.invalid_order',
        'Choose a plant and a valid order.',
        plantId ? 'orderId' : undefined,
      );
    return readIn(scope, () =>
      operationMaterialsList.page(
        this.db,
        (tx) =>
          tx
            .selectFrom('planning.production_order_operation')
            .select([
              'id',
              'version',
              'display_number as displayNumber',
              'production_order_id as orderId',
            ])
            .select(
              sql<boolean>`exists (
              select 1 from planning.production_order_material m
              where m.production_order_operation_id = production_order_operation.id
              and m.scope_id = production_order_operation.scope_id and m.retired_at is null
            )`.as('hasMaterials'),
            )
            .select(
              sql<boolean>`status in ('registered','planned') and not exists (
            select 1 from planning.job_order j where j.production_order_operation_id=production_order_operation.id and j.status <> 'planned'
          )`.as('editable'),
            )
            .where('scope_id', '=', plantId)
            .where(
              'production_order_id',
              '=',
              tx
                .selectFrom('planning.production_order')
                .select('id')
                .where('id', '=', orderId)
                .where('scope_id', '=', plantId)
                .where('status', '=', 'released'),
            ),
        args,
      ),
    );
  }

  materialLinePage(operationId: string, args: OrderMaterialArgs) {
    const scope = materialScope();
    const { plantId } = scope;
    if (!plantId || !z.uuid().safeParse(operationId).success)
      throw invalidInput(
        'planning.material.invalid_operation',
        'Choose a plant and a valid operation.',
        plantId ? 'operationId' : undefined,
      );
    return readIn(scope, async () => {
      const page = await orderMaterialList.page(
        this.db,
        (tx) =>
          tx
            .selectFrom('planning.production_order_material')
            .select([
              'id',
              'article_id as articleId',
              'source_warehouse_id as sourceWarehouseId',
              'quantity',
              'note',
            ])
            .where('scope_id', '=', plantId)
            .where('retired_at', 'is', null)
            .where(
              'production_order_operation_id',
              '=',
              tx
                .selectFrom('planning.production_order_operation as op')
                .innerJoin('planning.production_order as po', 'po.id', 'op.production_order_id')
                .select('op.id')
                .where('op.id', '=', operationId)
                .where('op.scope_id', '=', plantId)
                .where('po.scope_id', '=', plantId)
                .where('po.status', '=', 'released'),
            ),
        args,
      );
      const { articles, warehouses } = await this.db.transaction((tx) =>
        materialCodes(
          tx,
          plantId,
          page.edges.map(({ node }) => node),
        ),
      );
      return {
        ...page,
        edges: page.edges.map(({ cursor, node }) => ({
          cursor,
          node: {
            ...node,
            articleCode: articles.get(node.articleId) ?? null,
            warehouseCode: warehouses.get(node.sourceWarehouseId) ?? null,
          },
        })),
      };
    });
  }

  async materialLines(
    operations: readonly { id: string; version: number }[],
    first: number,
    preview = false,
  ) {
    const scope = materialScope();
    const { plantId } = scope;
    if (!plantId || !z.int().min(1).max(100).safeParse(first).success) throw materialLimit();
    return readIn(scope, () =>
      this.db.transaction(async (tx) => {
        const { rows } = await sql<{
          id: string;
          version: number;
          lines: {
            id: string;
            articleId: string;
            sourceWarehouseId: string;
            quantity: string;
            note: string | null;
          }[];
        }>`select op.id,op.version, array(
        select jsonb_build_object('id',m.id,'articleId',m.article_id,
          'sourceWarehouseId',m.source_warehouse_id,'quantity',m.quantity::text,'note',m.note)
        from planning.production_order_material m
        where m.production_order_operation_id=op.id and m.retired_at is null
        order by m.id limit ${first + 1}
      ) as lines from planning.production_order_operation op
      where op.scope_id=${plantId} and op.id=any(${operations.map((op) => op.id)}::uuid[])`.execute(
          tx,
        );
        if (!preview && rows.some((row) => row.lines.length > first)) throw materialLimit();
        const byId = new Map(rows.map((row) => [row.id, row]));
        const { articles, warehouses } = await materialCodes(
          tx,
          plantId,
          rows.flatMap((row) => (row.lines.length > first ? [] : row.lines)),
        );
        return operations.map((operation) => {
          const row = byId.get(operation.id);
          if (!row || row.version !== operation.version)
            throw new DomainError({
              code: 'core.version_conflict',
              status: HttpStatus.CONFLICT,
              message: 'Reload the changed operation.',
            });
          if (row.lines.length > first) return null;
          return row.lines.map((line) => ({
            ...line,
            articleCode: articles.get(line.articleId) ?? null,
            warehouseCode: warehouses.get(line.sourceWarehouseId) ?? null,
          }));
        });
      }),
    );
  }

  async lateFacts(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const { plantId, companyId } = scope;
    if (!plantId || !ids.length) return ids.map(() => null);
    return readIn(scope, () =>
      this.db.transaction((tx) => lateFactsForOrders(tx, { plantId, companyId }, ids)),
    );
  }

  async lateDetails(id: string) {
    const scope = requestScope('planning.productionOrder:read');
    const { plantId, companyId } = scope;
    if (!plantId || !z.uuid().safeParse(id).success)
      throw invalidInput(
        'planning.production_order.invalid_id',
        'Choose a plant and a valid production order.',
        plantId ? 'id' : undefined,
      );
    return readIn(scope, () =>
      this.db.transaction(async (tx) => {
        const place = { plantId, companyId };
        // Bound both the legacy aggregates and the per-job confirmation lookup.
        // An operation without a job still contributes a row to the comparison.
        const overflow = await tx
          .selectFrom('planning.production_order_operation as op')
          .leftJoin('planning.job_order as j', 'j.production_order_operation_id', 'op.id')
          .where('op.scope_id', '=', plantId)
          .where('op.production_order_id', '=', id)
          .where(sql<boolean>`j.status is distinct from 'cancelled'`)
          .select('op.id')
          .offset(100)
          .limit(1)
          .executeTakeFirst();
        if (overflow)
          throw new DomainError({
            code: 'planning.job_order_limit',
            status: HttpStatus.BAD_REQUEST,
            message: 'Late details support at most 100 jobs or empty operations per order.',
          });
        const [facts] = await lateFactsForOrders(tx, place, [id]);
        if (!facts) return null;
        const waits = await operationWaits(tx, place, id, facts.asOf);
        const [savedConflictKinds] = await this.savedConflicts(tx, plantId, [id]);
        return {
          facts: { ...facts, savedConflictKinds: savedConflictKinds ?? [] },
          operations: facts.operationTimes.map((time) => ({
            ...time,
            waitWorkingS: waits.get(time.sequence) ?? null,
          })),
        };
      }, 'repeatable read'),
    );
  }

  async confirmedConflictKinds(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const { plantId } = scope;
    if (!plantId || !ids.length) return ids.map(() => []);
    return readIn(scope, () => this.db.transaction((tx) => this.savedConflicts(tx, plantId, ids)));
  }

  private async savedConflicts(tx: DraftTx, plantId: string, ids: readonly string[]) {
    const { rows } = await sql<{ id: string; kind: string }>`
      select distinct op.production_order_id as id, conflict->>'kind' as kind
      from planning.production_order_operation op
      join planning.job_order j on j.production_order_operation_id=op.id
      join lateral (
        select conflicts from planning.schedule_commit
        where scope_id=${plantId} and job_order_ids @> array[j.id]
        order by revision desc limit 1
      ) saved on true
      cross join lateral jsonb_array_elements(saved.conflicts) conflict
      where op.scope_id=${plantId} and op.production_order_id=any(${ids}::uuid[])
        and j.status<>'cancelled' and j.equipment_id is not null
        and (conflict->>'jobOrderId'=j.id::text
          or (conflict->>'kind'='OVERLAP' and conflict->>'otherId'=j.id::text))
      order by id,kind`.execute(tx);
    const byOrder = Map.groupBy(rows, (row) => row.id);
    return ids.map((id) => byOrder.get(id)?.map((row) => row.kind) ?? []);
  }

  async byIds(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant || !ids.length) return ids.map(() => null);
    const orders = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .where('scope_id', '=', plant)
          .where('id', 'in', ids)
          .execute(),
      ),
    );
    const byId = new Map(orders.map((order) => [order.id, order]));
    return ids.map((id) => byId.get(id) ?? null);
  }

  page(args: ProductionOrderArgs) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    return readIn(scope, () =>
      productionOrderList.page(
        this.db,
        (tx) =>
          tx
            .selectFrom('planning.production_order')
            .select(recordColumns)
            .where('scope_id', '=', plant),
        args,
      ),
    );
  }

  async one(id: string): Promise<ProductionOrderRecord | null> {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant || !z.uuid().safeParse(id).success)
      throw invalidInput(
        'planning.production_order.invalid_id',
        'Choose a plant and a valid production order.',
        plant ? 'id' : undefined,
      );
    const order = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .where('scope_id', '=', plant)
          .where('id', '=', id)
          .executeTakeFirst(),
      ),
    );
    return order ?? null;
  }

  /**
   * The production orders at the request's read scopes, by number. A principal without
   * planning.productionOrder:read where the request runs gets core.forbidden.
   */
  list(): Promise<ProductionOrderRecord[]> {
    const scope = requestScope('planning.productionOrder:read');
    return readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .orderBy('number')
          .orderBy('id')
          .execute(),
      ),
    );
  }
}
