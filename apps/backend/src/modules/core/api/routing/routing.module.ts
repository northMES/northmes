// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { RoutingServiceModule } from '../../core/routing-service.module.ts';
import {
  OperationEquipmentFieldResolver,
  RoutingOperationFieldResolver,
} from './fields/routing-operation.field.resolver.ts';
import { AddOperationEquipment } from './mutations/add-operation-equipment.mutation.ts';
import { AddOperationTool } from './mutations/add-operation-tool.mutation.ts';
import { CreateRoutingOperation } from './mutations/create-routing-operation.mutation.ts';
import { RemoveOperationTool } from './mutations/remove-operation-tool.mutation.ts';
import { UpdateOperationTool } from './mutations/update-operation-tool.mutation.ts';
import { UpdateRoutingOperation } from './mutations/update-routing-operation.mutation.ts';
import { machineOperationList } from './queries/machine-operation.list.ts';
import { operationEquipmentList } from './queries/operation-equipment.list.ts';
import { operationToolList } from './queries/operation-tool.list.ts';
import { routingList } from './queries/routing.list.ts';
import { RoutingQueryResolver } from './queries/routing.query.resolver.ts';
import { routingOperationList } from './queries/routing-operation.list.ts';

@Module({
  imports: [RoutingServiceModule],
  providers: [
    RoutingQueryResolver,
    routingList.ConnectionResolver,
    machineOperationList.ConnectionResolver,
    RoutingOperationFieldResolver,
    OperationEquipmentFieldResolver,
    operationEquipmentList.ConnectionResolver,
    AddOperationEquipment,
    AddOperationTool,
    UpdateOperationTool,
    RemoveOperationTool,
    operationToolList.ConnectionResolver,
    routingOperationList.ConnectionResolver,
    CreateRoutingOperation,
    UpdateRoutingOperation,
  ],
})
export class RoutingModule {}
