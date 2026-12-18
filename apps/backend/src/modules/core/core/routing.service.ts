// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { z } from 'zod';
import {
  type RoutingArgs,
  routingOperationList,
} from '../api/routing/queries/routing-operation.list.ts';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { requestScope } from './access/request-scope.ts';
import { assignedOperations, operationColumns } from './routing-record.ts';

@Injectable()
export class RoutingService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<CoreDatabase>) {}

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
