// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { RoutingServiceModule } from '../../core/routing-service.module.ts';
import { CreateRoutingOperation } from './mutations/create-routing-operation.mutation.ts';
import { UpdateRoutingOperation } from './mutations/update-routing-operation.mutation.ts';
import { RoutingQueryResolver } from './queries/routing.query.resolver.ts';
import { routingOperationList } from './queries/routing-operation.list.ts';

@Module({
  imports: [RoutingServiceModule],
  providers: [
    RoutingQueryResolver,
    routingOperationList.ConnectionResolver,
    CreateRoutingOperation,
    UpdateRoutingOperation,
  ],
})
export class RoutingModule {}
