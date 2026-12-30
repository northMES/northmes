// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import {
  Args,
  Context,
  GraphQLISODateTime,
  ID,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import { OperationEquipment } from '../../../../core/public-api.ts';
import { JobOrderService } from '../../../core/job-order.service.ts';
import type { ProductionOrderRecord } from '../../../core/production-order.service.ts';
import { ProductionOrder } from '../../production-order/types/production-order.type.ts';
import { GanttJob } from '../types/gantt-job.type.ts';
import { GanttRow } from '../types/gantt-row.type.ts';
import { GanttSpan } from '../types/gantt-span.type.ts';
import { GanttTool } from '../types/gantt-tool.type.ts';
import { type GanttRowArgs, ganttRowList } from './gantt-row.list.ts';

@Resolver(() => GanttRow)
export class GanttRowQueryResolver {
  constructor(@Inject(JobOrderService) private readonly service: JobOrderService) {}

  @Query(() => ganttRowList.Connection, {
    description:
      'Order rows at this plant, including undated and unplaced orders. Needs planning.productionOrder:read.',
  })
  async planningGanttRows(
    @Args({ type: () => ganttRowList.Args }) args: GanttRowArgs,
    @Args('withJobsOnly', {
      type: () => Boolean,
      defaultValue: false,
      description: 'Only orders with at least one non-cancelled job, including unplaced work.',
    })
    withJobsOnly: boolean,
    @Args('orderIds', {
      type: () => [ID],
      nullable: true,
      description: 'Limit rows to one to 100 production order IDs.',
    })
    orderIds?: string[] | null,
  ) {
    const page = await this.service.rows(args, withJobsOnly, orderIds);
    // Aliased pages have independent job limits even if their loads run in the same tick.
    const pageKey = page.edges.map(({ node }) => node.id).join(',');
    return {
      ...page,
      edges: page.edges.map((edge) => ({ ...edge, node: { ...edge.node, pageKey } })),
    };
  }

  @Query(() => [GanttJob], {
    description:
      'Up to 5,000 job summaries for one page of orders at this plant. Needs planning.productionOrder:read.',
  })
  planningGanttJobs(
    @Args('orderIds', { type: () => [ID], description: 'One to 100 production order IDs.' })
    ids: string[],
    @Args('first', {
      type: () => Int,
      defaultValue: 5000,
      description: 'Maximum jobs across all orders. Refuses larger results.',
    })
    first: number,
  ) {
    return this.service.pageJobs(ids, first);
  }

  @Query(() => [GanttTool], {
    description:
      'Active tool choices. Needs planning.productionOrder:read, core.routing:read, core.article:read and core.tool:read.',
  })
  planningGanttTools(
    @Args('orderIds', { type: () => [ID], description: 'One to 100 production order IDs.' })
    ids: string[],
    @Args('first', { type: () => Int, description: 'Maximum assignments, from 1 to 5,000.' })
    first: number,
  ) {
    return this.service.pageTools(ids, first);
  }

  @Query(() => [OperationEquipment], {
    description:
      'Current machine rates for released operations on one order page. Requires order, routing and equipment read permissions.',
  })
  planningGanttAssignments(
    @Args('orderIds', { type: () => [ID], description: 'One to 100 production order IDs.' })
    ids: string[],
    @Args('first', {
      type: () => Int,
      description: 'Maximum assignments, from 1 to 5,000. Refuses larger results.',
    })
    first: number,
  ) {
    return this.service.pageAssignments(ids, first);
  }

  @ResolveField(() => ProductionOrder, {
    description: 'The production order, including its recorded deadline.',
  })
  order(@Parent() row: ProductionOrderRecord) {
    return row;
  }

  @ResolveField(() => GanttSpan, {
    nullable: true,
    description: 'First setup through last end across all dates, or null without placed jobs.',
  })
  span(@Parent() row: GanttRow, @Context() context: RequestContext) {
    return loaderFor(context, 'planning.ganttSpans', (ids: readonly string[]) =>
      this.service.spans(ids),
    ).load(row.id);
  }

  @ResolveField(() => GraphQLISODateTime, {
    nullable: true,
    description: 'First setup start across all dates, or null without placed jobs.',
  })
  async firstSetupStartAt(@Parent() row: GanttRow, @Context() context: RequestContext) {
    return (await this.span(row, context))?.setupStartAt ?? null;
  }

  @ResolveField(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Last exclusive end across all dates, or null without placed jobs.',
  })
  async lastEndAt(@Parent() row: GanttRow, @Context() context: RequestContext) {
    return (await this.span(row, context))?.endAt ?? null;
  }

  @ResolveField(() => [GanttJob], {
    description: 'Jobs in operation sequence, including those without a placement.',
  })
  jobs(
    @Parent() row: GanttRow & { pageKey: string },
    @Context() context: RequestContext,
    @Args('first', {
      type: () => Int,
      defaultValue: 100,
      description: 'Maximum jobs per order. Refuses larger results.',
    })
    first: number,
  ) {
    return loaderFor(
      context,
      `planning.ganttJobs:${first}:${row.pageKey}`,
      (ids: readonly string[]) => this.service.forOrders(ids, first),
    ).load(row.id);
  }
}
