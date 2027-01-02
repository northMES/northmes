// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { type InferResult, sql, type Transaction } from 'kysely';
import { z } from 'zod';
import {
  type MachineOperationArgs,
  machineOperationList,
} from '../api/routing/queries/machine-operation.list.ts';
import {
  type EquipmentArgs,
  operationEquipmentList,
} from '../api/routing/queries/operation-equipment.list.ts';
import { operationToolList, type ToolArgs } from '../api/routing/queries/operation-tool.list.ts';
import { type RegisterArgs, routingList } from '../api/routing/queries/routing.list.ts';
import {
  type RoutingArgs,
  routingOperationList,
} from '../api/routing/queries/routing-operation.list.ts';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { can } from './access/access.ts';
import { requestScope } from './access/request-scope.ts';
import {
  assignedArticles,
  assignedOperations,
  equipmentColumns,
  operationColumns,
  operationTools,
} from './routing-record.ts';

@Injectable()
export class RoutingService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<CoreDatabase>) {}

  machineOperations(id: string, args: MachineOperationArgs) {
    const { plantId } = requestScope('core.equipment:read');
    requestScope('core.article:read');
    requestScope('core.routing:read');
    if (!plantId || !z.uuid().safeParse(id).success)
      throw new BadRequestException('Choose a plant and a valid machine.');
    // The list uses the assignment id as its cursor tie-breaker, even for shared operations.
    const assignments = (tx: Transaction<CoreDatabase>) =>
      tx
        .selectFrom('core.active_operation_equipment as link')
        .innerJoin('core.routing_operation as op', 'op.id', 'link.routing_operation_id')
        .innerJoin('core.routing as route', 'route.id', 'op.routing_id')
        .innerJoin('core.article as article', 'article.id', 'route.article_id')
        .where('link.scope_id', '=', plantId)
        .where('link.equipment_id', '=', id)
        .where('article.id', 'in', assignedArticles(tx, plantId).select('id'))
        .select([
          'link.id',
          'link.equipment_id as equipmentId',
          'link.is_default as isDefault',
          'op.id as routingOperationId',
          'op.name',
          'op.operation_number',
          'article.code as articleNumber',
        ]);
    type Derived = { links: InferResult<ReturnType<typeof assignments>>[number] };
    const db: ScopedDatabase<CoreDatabase & Derived> = {
      transaction: (fn) => this.db.transaction((tx) => fn(tx.$extendTables<Derived>())),
    };
    return machineOperationList.page(
      db,
      (tx) =>
        tx
          .selectFrom(assignments(tx).as('links'))
          .select([
            'id',
            'equipmentId',
            'isDefault',
            'routingOperationId',
            'name',
            'operation_number as operationNumber',
            'articleNumber',
          ]),
      args,
    );
  }

  async operationCounts(ids: readonly string[]) {
    const { plantId, principal } = requestScope('core.equipment:read');
    if (
      !plantId ||
      !can(principal, 'core.article:read', plantId) ||
      !can(principal, 'core.routing:read', plantId)
    )
      return ids.map(() => null);
    const rows = await this.db.transaction((tx) =>
      tx
        .selectFrom('core.active_operation_equipment')
        .where('scope_id', '=', plantId)
        .where('equipment_id', 'in', ids)
        .where('routing_operation_id', 'in', assignedOperations(tx, plantId).select('id'))
        .groupBy('equipment_id')
        .select(['equipment_id', sql<number>`count(*)::int`.as('count')])
        .execute(),
    );
    const counts = new Map(rows.map((row) => [row.equipment_id, row.count]));
    return ids.map((id) => counts.get(id) ?? 0);
  }

  register(args: RegisterArgs, articleNumber?: string | null, withOperations?: boolean | null) {
    const { plantId } = requestScope('core.routing:read');
    requestScope('core.article:read');
    const number = z.string().min(1).nullish().safeParse(articleNumber);
    const required = z.boolean().nullish().safeParse(withOperations);
    if (!plantId || !number.success || !required.success)
      throw new BadRequestException('Choose a plant and a valid article number.');
    return routingList.page(
      this.db,
      (tx) => {
        let articles = assignedArticles(tx, plantId);
        if (number.data != null) articles = articles.where('code', '=', number.data);
        let routes = tx.selectFrom('core.routing').select('article_id');
        if (required.data)
          routes = routes.where(
            'id',
            'in',
            tx.selectFrom('core.routing_operation').select('routing_id'),
          );
        return articles
          .where('id', 'in', routes)
          .select(['id', 'id as articleId', 'code as articleNumber', 'name as articleName'])
          .select(
            sql<number>`(select count(*)::int from core.routing_operation op
          join core.routing r on r.id = op.routing_id where r.article_id = core.article.id)`.as(
              'operationCount',
            ),
          );
      },
      args,
    );
  }

  machines(target: { operationId: string } | { articleId: string }, args: EquipmentArgs) {
    const { plantId } = requestScope('core.routing:read');
    requestScope('core.equipment:read');
    const id = 'operationId' in target ? target.operationId : target.articleId;
    if (!plantId || !z.uuid().safeParse(id).success)
      throw new BadRequestException('Choose a plant and a valid operation or article.');
    return operationEquipmentList.page(
      this.db,
      (tx) =>
        tx
          .selectFrom('core.active_operation_equipment')
          .select(equipmentColumns)
          .select(['code as machineCode', 'name as machineName'])
          .where('scope_id', '=', plantId)
          .where(
            'routing_operation_id',
            'in',
            'operationId' in target
              ? assignedOperations(tx, plantId).select('id').where('id', '=', id)
              : assignedOperations(tx, plantId, id).select('id'),
          ),
      args,
    );
  }

  tools(args: ToolArgs, articleId?: string | null, toolId?: string | null) {
    const { plantId } = requestScope('core.routing:read');
    requestScope('core.tool:read');
    requestScope('core.article:read');
    if (
      !plantId ||
      (articleId == null) === (toolId == null) ||
      !z.uuid().safeParse(articleId ?? toolId).success
    )
      throw new BadRequestException('Choose a plant and one article or tool.');
    return operationToolList.page(
      this.db,
      (tx) => {
        const links = operationTools(tx, plantId, articleId ?? undefined);
        return toolId ? links.where('tool_id', '=', toolId) : links;
      },
      args,
    );
  }

  operations(articleId: string, args: RoutingArgs) {
    const { plantId } = requestScope('core.routing:read');
    if (!plantId || !z.uuid().safeParse(articleId).success)
      throw new BadRequestException('Choose a plant and a valid article.');
    return routingOperationList.page(
      this.db,
      (tx) => assignedOperations(tx, plantId, articleId).select(operationColumns),
      args,
    );
  }
}
