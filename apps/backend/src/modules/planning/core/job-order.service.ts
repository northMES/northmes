// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { z } from 'zod';
import { requestScope } from '../../core/public-api.ts';
import { type JobOrderArgs, jobOrderList } from '../api/job-order/queries/job-order.list.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';

@Injectable()
export class JobOrderService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<PlanningDatabase>) {}

  list(filter: { orderId: string } | 'unplaced', args: JobOrderArgs) {
    const { plantId } = requestScope('planning.productionOrder:read');
    if (!plantId || (filter !== 'unplaced' && !z.uuid().safeParse(filter.orderId).success))
      throw new BadRequestException('Choose a plant and a valid production order.');
    return jobOrderList.page(
      this.db,
      (tx) => {
        const jobs = tx
          .selectFrom('planning.job_order_detail')
          .select([
            'id',
            'version',
            'quantity',
            'status',
            'name',
            'display_number as displayNumber',
            'production_order_id as productionOrderId',
            'production_order_operation_id as productionOrderOperationId',
            'source_operation_id as sourceOperationId',
            'source_operation_version as sourceOperationVersion',
            'equipment_id as equipmentId',
            'cycle_time_s as cycleTimeS',
            'operation_status as operationStatus',
            'cycle_time_entry as cycleTimeEntry',
            'retool_time_entry as retoolTimeEntry',
            'fixed_time_entry as fixedTimeEntry',
            'lead_time_entry as leadTimeEntry',
          ])
          .where('scope_id', '=', plantId);
        return filter === 'unplaced'
          ? jobs
              .where('equipment_id', 'is', null)
              .where('status', 'not in', ['finished', 'cancelled'])
          : jobs.where('production_order_id', '=', filter.orderId);
      },
      args,
    );
  }
}
