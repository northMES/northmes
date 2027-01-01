// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { RoutingService } from '../../../core/routing.service.ts';
import { RoutingOperation } from '../types/routing-operation.type.ts';
import { type MachineOperationArgs, machineOperationList } from './machine-operation.list.ts';
import { type EquipmentArgs, operationEquipmentList } from './operation-equipment.list.ts';
import { operationToolList, type ToolArgs } from './operation-tool.list.ts';
import { type RegisterArgs, routingList } from './routing.list.ts';
import { type RoutingArgs, routingOperationList } from './routing-operation.list.ts';

@Resolver(() => RoutingOperation)
export class RoutingQueryResolver {
  constructor(@Inject(RoutingService) private readonly routings: RoutingService) {}

  @Query(() => machineOperationList.Connection, {
    description:
      'Operations allowed on this machine at this plant. Needs core.routing:read, core.article:read and core.equipment:read.',
  })
  coreMachineOperations(
    @Args('equipmentId', { type: () => ID, description: 'The machine to inspect.' })
    equipmentId: string,
    @Args({ type: () => machineOperationList.Args }) args: MachineOperationArgs,
  ) {
    return this.routings.machineOperations(equipmentId, args);
  }

  @Query(() => routingList.Connection, {
    description:
      'Routings of active articles assigned to this plant. Needs core.routing:read and core.article:read.',
  })
  coreRoutings(
    @Args({ type: () => routingList.Args }) args: RegisterArgs,
    @Args('articleNumber', {
      type: () => String,
      nullable: true,
      description: 'Exact article code.',
    })
    articleNumber?: string | null,
    @Args('withOperations', {
      type: () => Boolean,
      nullable: true,
      description: 'Only include routings with at least one operation.',
    })
    withOperations?: boolean | null,
  ) {
    return this.routings.register(args, articleNumber, withOperations);
  }

  @Query(() => operationEquipmentList.Connection, {
    description:
      'All active machine assignments for one article at this plant. Needs core.routing:read and core.equipment:read.',
  })
  coreRoutingEquipment(
    @Args('articleId', { type: () => ID, description: 'The article to make.' }) articleId: string,
    @Args({ type: () => operationEquipmentList.Args }) args: EquipmentArgs,
  ) {
    return this.routings.machines({ articleId }, args);
  }

  @Query(() => operationEquipmentList.Connection, {
    description:
      'Active machines allowed for this operation at this plant. Needs core.routing:read and core.equipment:read.',
  })
  coreOperationEquipment(
    @Args('routingOperationId', { type: () => ID, description: 'The operation to run.' })
    id: string,
    @Args({ type: () => operationEquipmentList.Args }) args: EquipmentArgs,
  ) {
    return this.routings.machines({ operationId: id }, args);
  }

  @Query(() => operationToolList.Connection, {
    description:
      'Tool assignments including archived tools at this plant. Supply either articleId or toolId. Needs core.routing:read, core.article:read and core.tool:read.',
  })
  coreOperationTools(
    @Args({ type: () => operationToolList.Args }) args: ToolArgs,
    @Args('articleId', {
      type: () => ID,
      nullable: true,
      description: 'Read the tools of this routing.',
    })
    articleId?: string | null,
    @Args('toolId', {
      type: () => ID,
      nullable: true,
      description: 'Read the operations using this tool.',
    })
    toolId?: string | null,
  ) {
    return this.routings.tools(args, articleId, toolId);
  }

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
