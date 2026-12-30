// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import {
  Args,
  Context,
  Float,
  GraphQLISODateTime,
  ID,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { CycleTimeUnit, loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import { OperationEquipment } from '../../../../core/public-api.ts';
import { JobOrderService } from '../../../core/job-order.service.ts';
import {
  type ProductionOrderRecord,
  ProductionOrderService,
} from '../../../core/production-order.service.ts';
import { ProductionOrder } from '../../production-order/types/production-order.type.ts';
import { JobOrder } from '../types/job-order.type.ts';
import { OrderReservation } from '../types/order-reservation.type.ts';
import { ProductionOrderOperation } from '../types/production-order-operation.type.ts';
import { WorkloadBucket } from '../types/workload-bucket.type.ts';
import { WorkloadClock } from '../types/workload-clock.type.ts';
import { type JobOrderArgs, jobOrderList } from './job-order.list.ts';

@Resolver(() => JobOrder)
export class JobOrderQueryResolver {
  constructor(
    @Inject(JobOrderService) private readonly jobs: JobOrderService,
    @Inject(ProductionOrderService) private readonly orders: ProductionOrderService,
  ) {}

  @Query(() => WorkloadClock, {
    nullable: true,
    description:
      'Clock of the request plant, null without a default calendar. Needs planning.productionOrder:read, core.calendar:read and core.equipment:read.',
  })
  planningWorkloadClock() {
    return this.jobs.workloadClock();
  }

  @Query(() => [WorkloadBucket], {
    description:
      'Saved workload at the request plant, up to 5,000 rows. Needs planning.productionOrder:read, core.calendar:read and core.equipment:read.',
  })
  planningWorkload(
    @Args('from', { type: () => GraphQLISODateTime, description: 'Inclusive start instant.' })
    from: Date,
    @Args('to', { type: () => GraphQLISODateTime, description: 'Exclusive end instant.' }) to: Date,
    @Args('bucket', { type: () => String, description: 'shift, productionDay, isoWeek or month.' })
    bucket: string,
    @Args('plantId', {
      type: () => ID,
      nullable: true,
      description: 'Must match the request plant.',
    })
    plantId: string | null,
    @Args('equipmentIds', {
      type: () => [ID],
      nullable: true,
      description: 'Omit for all machines.',
    })
    equipmentIds: string[] | null,
  ) {
    return this.jobs.workload({ from, to, bucket, plantId, equipmentIds });
  }

  @Query(() => [JobOrder], {
    description:
      'Placed jobs overlapping one time chunk at the request plant. Needs planning.productionOrder:read.',
  })
  planningBoard(
    @Args('from', { type: () => GraphQLISODateTime, description: 'Inclusive start instant.' })
    from: Date,
    @Args('to', { type: () => GraphQLISODateTime, description: 'Exclusive end instant.' }) to: Date,
    @Args('first', {
      type: () => Int,
      defaultValue: 5000,
      description: 'Maximum jobs in the chunk. Refuses larger results.',
    })
    first: number,
    @Args('equipmentIds', {
      type: () => [ID],
      nullable: true,
      description: 'Machine IDs. Omit for all machines.',
    })
    equipmentIds?: string[] | null,
  ) {
    return this.jobs.chunk({ from, to, equipmentIds, first });
  }

  @Query(() => jobOrderList.Connection, {
    description:
      'Open jobs at the request plant by start, or all jobs of one order by sequence. Needs planning.productionOrder:read.',
  })
  planningJobOrders(
    @Args('productionOrderId', {
      type: () => ID,
      nullable: true,
      description: 'Production order to inspect.',
    })
    productionOrderId: string | null,
    @Args('equipmentId', {
      type: () => ID,
      nullable: true,
      description: 'Machine ID or none for unplaced. Needs core.equipment:read.',
    })
    equipmentId: string | null,
    @Args('articleId', {
      type: () => ID,
      nullable: true,
      description: 'Article ID. Needs core.article:read.',
    })
    articleId: string | null,
    @Args('status', {
      type: () => String,
      nullable: true,
      description: 'Only jobs with this status, including finished or cancelled.',
    })
    status: string | null,
    @Args('late', {
      type: () => Boolean,
      nullable: true,
      description:
        'Match the whole saved order. Both values exclude unknown lateness. Narrow to 5,000 orders with deadlines or fewer.',
    })
    late: boolean | null,
    @Args('withMyDraft', {
      type: () => Boolean,
      defaultValue: false,
      description:
        'Apply your private placements before filtering and paging. Needs planning.jobOrder:lock. Order timing stays saved.',
    })
    withMyDraft: boolean,
    @Args({ type: () => jobOrderList.Args }) args: JobOrderArgs,
  ) {
    return this.jobs.list(
      { productionOrderId, equipmentId, articleId, status, late, withMyDraft },
      args,
    );
  }

  @Query(() => jobOrderList.Connection, {
    description:
      'Open jobs without a machine at the request plant, independent of the visible dates. Needs planning.productionOrder:read.',
  })
  planningUnplacedJobOrders(@Args({ type: () => jobOrderList.Args }) args: JobOrderArgs) {
    return this.jobs.list('unplaced', args);
  }

  @ResolveField(() => OrderReservation, {
    nullable: true,
    description: 'Active order reservation, without draft contents.',
  })
  softLock(@Parent() job: Pick<JobOrder, 'productionOrderId'>, @Context() context: RequestContext) {
    return loaderFor(context, 'planning.softLock', (ids: readonly string[]) =>
      this.jobs.reservations(ids),
    ).load(job.productionOrderId);
  }

  @ResolveField(() => [ID], {
    description:
      'Eligible machine IDs for the timeline. Needs core.routing:read and core.equipment:read.',
  })
  async eligibleEquipmentIds(
    @Parent() job: Pick<JobOrder, 'sourceOperationId'>,
    @Context() context: RequestContext,
  ) {
    const assignments = await this.assignments(job, context);
    return assignments.map((assignment) => assignment.equipmentId);
  }

  @ResolveField(() => [OperationEquipment], {
    description:
      'Current active assignments at this plant. Needs core.routing:read and core.equipment:read.',
  })
  assignments(
    @Parent() job: Pick<JobOrder, 'sourceOperationId'>,
    @Context() context: RequestContext,
  ) {
    return loaderFor(context, 'planning.assignments', (ids: readonly string[]) =>
      this.jobs.assignments(ids),
    ).load(job.sourceOperationId);
  }

  @ResolveField(() => ProductionOrderOperation, {
    nullable: true,
    description: 'The operation copied at release, if visible.',
  })
  operation(
    @Parent() job: Pick<JobOrder, 'productionOrderOperationId'>,
    @Context() context: RequestContext,
  ) {
    return loaderFor(context, 'planning.operation', (ids: readonly string[]) =>
      this.jobs.operations(ids),
    ).load(job.productionOrderOperationId);
  }

  @ResolveField(() => ProductionOrder, {
    nullable: true,
    description: 'The production order at this plant, if visible.',
  })
  productionOrder(
    @Parent() job: JobOrder & { savedOrder?: ProductionOrderRecord },
    @Context() context: RequestContext,
  ) {
    if (job.savedOrder) return job.savedOrder;
    return loaderFor(context, 'planning.productionOrder', (ids: readonly string[]) =>
      this.orders.byIds(ids),
    ).load(job.productionOrderId);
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
