// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Float, ID, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CycleTimeUnit } from '@northmes/sdk/graphql';
import { JobOrderService } from '../../../core/job-order.service.ts';
import { JobOrder } from '../types/job-order.type.ts';
import { type JobOrderArgs, jobOrderList } from './job-order.list.ts';

@Resolver(() => JobOrder)
export class JobOrderQueryResolver {
  constructor(@Inject(JobOrderService) private readonly jobs: JobOrderService) {}

  @Query(() => jobOrderList.Connection, {
    description:
      'Jobs of one production order at the request plant. Needs planning.productionOrder:read.',
  })
  planningJobOrders(
    @Args('productionOrderId', { type: () => ID, description: 'Production order to inspect.' })
    id: string,
    @Args({ type: () => jobOrderList.Args }) args: JobOrderArgs,
  ) {
    return this.jobs.list(id, args);
  }

  @ResolveField(() => Float, {
    description: 'Base cycle time at release, before machine overrides.',
  })
  cycleTime(
    @Parent() job: JobOrder,
    @Args('unit', {
      type: () => CycleTimeUnit,
      defaultValue: 'SECOND',
      description: 'Time or rate unit to return.',
    })
    unit: CycleTimeUnit,
  ) {
    switch (unit) {
      case 'SECOND':
        return job.cycleTimeS;
      case 'MINUTE':
        return job.cycleTimeS / 60;
      case 'PIECES_PER_MINUTE':
        return 60 / job.cycleTimeS;
      case 'PIECES_PER_HOUR':
        return 3600 / job.cycleTimeS;
    }
  }
}
