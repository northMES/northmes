// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { JobOrderService } from '../../core/job-order.service.ts';
import { ProductionOrderServiceModule } from '../../core/production-order-service.module.ts';
import { GanttJobQueryResolver } from './queries/gantt-job.query.resolver.ts';
import { ganttRowList } from './queries/gantt-row.list.ts';
import { GanttRowQueryResolver } from './queries/gantt-row.query.resolver.ts';
import { jobOrderList } from './queries/job-order.list.ts';
import { JobOrderQueryResolver } from './queries/job-order.query.resolver.ts';

@Module({
  imports: [ProductionOrderServiceModule],
  providers: [
    JobOrderService,
    JobOrderQueryResolver,
    jobOrderList.ConnectionResolver,
    GanttRowQueryResolver,
    GanttJobQueryResolver,
    ganttRowList.ConnectionResolver,
  ],
})
export class JobOrderModule {}
