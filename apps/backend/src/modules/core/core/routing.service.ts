// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { sql } from 'kysely';
import { z } from 'zod';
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
import { requestScope } from './access/request-scope.ts';
import { invalidInput } from './invalid-input.ts';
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

  register(args: RegisterArgs, articleNumber?: string | null, withOperations?: boolean | null) {
    const { plantId } = requestScope('core.routing:read');
    requestScope('core.article:read');
    const number = z.string().min(1).nullish().safeParse(articleNumber);
    const required = z.boolean().nullish().safeParse(withOperations);
    if (!plantId || !number.success || !required.success)
      throw invalidInput(
        'core.invalid_routing_filter',
        'Choose a plant and a valid article number.',
        !number.success && 'articleNumber',
        !required.success && 'withOperations',
      );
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
      throw invalidInput(
        'core.invalid_operation_equipment_target',
        'Choose a plant and a valid operation or article.',
        Boolean(plantId) && ('operationId' in target ? 'routingOperationId' : 'articleId'),
      );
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
    const oneTarget = (articleId == null) !== (toolId == null);
    if (!plantId || !oneTarget || !z.uuid().safeParse(articleId ?? toolId).success)
      throw invalidInput(
        'core.invalid_operation_tool_target',
        'Choose a plant and one article or tool.',
        Boolean(plantId) && oneTarget && (articleId == null ? 'toolId' : 'articleId'),
      );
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
      throw invalidInput(
        'core.invalid_routing_article',
        'Choose a plant and a valid article.',
        Boolean(plantId) && 'articleId',
      );
    return routingOperationList.page(
      this.db,
      (tx) => assignedOperations(tx, plantId, articleId).select(operationColumns),
      args,
    );
  }
}
