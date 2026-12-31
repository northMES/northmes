// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime, type Presentation } from '@northmes/contracts/format';
import type { GanttJobOrder } from './gantt-data.ts';

/** Use the acquisition instant even when a renewal moves the expiry. */
export function reservationSince(
  holder: string,
  takenAt: string | null | undefined,
  timeZone: string,
  formats: Presentation,
): string {
  return takenAt
    ? `${holder} since ${formatPlantDateTime(Date.parse(takenAt), { ...formats, timeZone }, { zoneName: 'always' })}`
    : holder;
}

export function reservationHolder(job: GanttJobOrder): string {
  return job.reservedByMe ? 'You' : (job.holderName ?? 'Another planner');
}

export function reservationText(
  job: GanttJobOrder,
  timeZone: string,
  formats: Presentation,
): string {
  return reservationSince(reservationHolder(job), job.takenAt, timeZone, formats);
}
