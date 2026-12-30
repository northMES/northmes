// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime } from '@northmes/contracts/format';
import type { GanttJobOrder } from './gantt-data.ts';

/** Use the acquisition instant even when a renewal moves the expiry. */
export function reservationText(job: GanttJobOrder, timeZone: string): string {
  const holder = job.reservedByMe ? 'You' : (job.holderName ?? 'Another planner');
  return job.takenAt
    ? `${holder} since ${formatPlantDateTime(Date.parse(job.takenAt), timeZone, { zoneLabel: true })}`
    : holder;
}
