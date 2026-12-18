// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { RoutingService } from '../../../core/routing.service.ts';
import { RoutingOperation } from '../types/routing-operation.type.ts';

@Resolver(() => RoutingOperation)
export class RoutingQueryResolver {
  constructor(@Inject(RoutingService) private readonly routings: RoutingService) {}

  @Query(() => [RoutingOperation], {
    description:
      'Operations in number order for an article assigned to this plant. Needs core.routing:read.',
  })
  coreRoutingOperations(
    @Args('articleId', { type: () => ID, description: 'The article to make.' }) articleId: string,
  ) {
    return this.routings.operations(articleId);
  }
}
