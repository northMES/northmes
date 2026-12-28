// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Context, ID, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import type { RequestContext } from '@northmes/sdk/graphql';
import { GanttJob } from '../types/gantt-job.type.ts';
import { OrderReservation } from '../types/order-reservation.type.ts';
import { ProductionOrderOperation } from '../types/production-order-operation.type.ts';
import { JobOrderQueryResolver } from './job-order.query.resolver.ts';

@Resolver(() => GanttJob)
export class GanttJobQueryResolver {
  constructor(@Inject(JobOrderQueryResolver) private readonly jobs: JobOrderQueryResolver) {}

  @ResolveField(() => OrderReservation, {
    nullable: true,
    description: 'Active order reservation, without draft contents.',
  })
  softLock(@Parent() job: GanttJob, @Context() context: RequestContext) {
    return this.jobs.softLock(job, context);
  }

  @ResolveField(() => [ID], {
    description: 'Eligible machines at the plant. Needs core.routing:read and core.equipment:read.',
  })
  eligibleEquipmentIds(@Parent() job: GanttJob, @Context() context: RequestContext) {
    return this.jobs.eligibleEquipmentIds(job, context);
  }

  @ResolveField(() => ProductionOrderOperation, {
    nullable: true,
    description: 'Operation copied at release, if visible.',
  })
  operation(@Parent() job: GanttJob, @Context() context: RequestContext) {
    return this.jobs.operation(job, context);
  }
}
