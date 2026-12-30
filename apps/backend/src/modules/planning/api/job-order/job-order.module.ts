// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { ArticleServiceModule } from '../../../core/public-api.ts';
import { DraftService } from '../../core/draft.service.ts';
import { JobOrderService } from '../../core/job-order.service.ts';
import { ProductionOrderServiceModule } from '../../core/production-order-service.module.ts';
import { BreakSoftLock } from './mutations/break-soft-lock.mutation.ts';
import { CommitScheduleChanges } from './mutations/commit-schedule-changes.mutation.ts';
import { ReplaceDraft } from './mutations/replace-draft.mutation.ts';
import { SetOperationLocked } from './mutations/set-operation-locked.mutation.ts';
import { DraftQueryResolver } from './queries/draft.query.resolver.ts';
import { FrozenRatesQueryResolver } from './queries/frozen-rates.query.resolver.ts';
import { GanttJobQueryResolver } from './queries/gantt-job.query.resolver.ts';
import { ganttRowList } from './queries/gantt-row.list.ts';
import { GanttRowQueryResolver } from './queries/gantt-row.query.resolver.ts';
import { jobOrderList } from './queries/job-order.list.ts';
import { JobOrderQueryResolver } from './queries/job-order.query.resolver.ts';

@Module({
  imports: [ProductionOrderServiceModule, ArticleServiceModule],
  providers: [
    BreakSoftLock,
    DraftService,
    DraftQueryResolver,
    FrozenRatesQueryResolver,
    ReplaceDraft,
    SetOperationLocked,
    CommitScheduleChanges,
    JobOrderService,
    JobOrderQueryResolver,
    jobOrderList.ConnectionResolver,
    GanttRowQueryResolver,
    GanttJobQueryResolver,
    ganttRowList.ConnectionResolver,
  ],
})
export class JobOrderModule {}
