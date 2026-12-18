// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { RoutingService } from '../../../core/routing.service.ts';
import { RoutingOperation } from '../types/routing-operation.type.ts';
import { type RoutingArgs, routingOperationList } from './routing-operation.list.ts';

@Resolver(() => RoutingOperation)
export class RoutingQueryResolver {
  constructor(@Inject(RoutingService) private readonly routings: RoutingService) {}

  @Query(() => routingOperationList.Connection, {
    description:
      'Operations in number order for an article assigned to this plant. Needs core.routing:read.',
  })
  coreRoutingOperations(
    @Args('articleId', { type: () => ID, description: 'The article to make.' }) articleId: string,
    @Args({ type: () => routingOperationList.Args }) args: RoutingArgs,
  ) {
    return this.routings.operations(articleId, args);
  }
}
