// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { JobOrderService } from '../../core/job-order.service.ts';
import { jobOrderList } from './queries/job-order.list.ts';
import { JobOrderQueryResolver } from './queries/job-order.query.resolver.ts';

@Module({ providers: [JobOrderService, JobOrderQueryResolver, jobOrderList.ConnectionResolver] })
export class JobOrderModule {}
