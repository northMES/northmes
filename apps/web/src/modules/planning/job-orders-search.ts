// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';
import type { JobOrderStatus } from './gantt-data.ts';
import {
  commaList,
  defined,
  lateOnlyKey,
  sortOf as listSortOf,
  type SortKey,
  searchText,
  sortedBy as sortedListBy,
  sortKeys,
} from './order-list-search.ts';
import { orderPageSearch } from './order-page-search.ts';

/** The sortable columns of the job order table, by their column ids. */
export const jobOrdersSortIds = [
  'jobOrder',
  'machine',
  'start',
  'end',
  'deadline',
  'plannedEnd',
  'lateBy',
] as const;

export type JobOrdersSortId = (typeof jobOrdersSortIds)[number];

/** A sort in the URL's sort key: a column id, with a leading minus for descending (ui-222). */
export type JobOrdersSort = SortKey<JobOrdersSortId>;

/** The statuses of a job order, which the Status filter offers. */
export const jobOrderStatusValues = [
  'planned',
  'started',
  'finished',
] as const satisfies readonly JobOrderStatus[];

/** The statuses the table lists while the Status filter picks none: the open job orders. */
export const openJobOrderStatuses: readonly JobOrderStatus[] = ['planned', 'started'];

/** The token of the Machine filter and group for a job order that is not placed. */
export const notPlaced = 'none';

/** The fields the job order table groups by (ADR 0091). */
export const jobOrderGroupKeys = ['equipment', 'startDay'] as const;
export type JobOrderGroupKey = (typeof jobOrderGroupKeys)[number];

/** The default sort, Start ascending, which stays out of the URL. */
const defaultSort: JobOrdersSortId = 'start';

/**
 * The view state of the job orders page in the URL (ADR 0091, ADR 0062): the search in q, Late
 * only in late=1, one key per filter field, named as the planningJobOrders filter, with a comma
 * list of the picked values, Group by in group, and the sort. The page has no range, so zoom and
 * from are dropped.
 */
export interface JobOrdersSearch {
  readonly q?: string;
  /** 1 keeps the job orders of orders that are late at now. */
  readonly late?: 1;
  /** The picked machines by code, and none for Not placed. */
  readonly equipment?: readonly string[];
  readonly status?: readonly JobOrderStatus[];
  readonly article?: readonly string[];
  readonly group?: JobOrderGroupKey;
  readonly sort?: JobOrdersSort;
}

/** The URL keys, each of which falls back to its default on its own (ADR 0062). */
const searchKeys = z.object({
  q: searchText,
  late: lateOnlyKey,
  equipment: commaList(z.string().min(1).max(64)),
  status: commaList(z.enum(jobOrderStatusValues)),
  article: commaList(z.string().min(1).max(100)),
  group: z.enum(jobOrderGroupKeys).optional().catch(undefined),
  sort: sortKeys(jobOrdersSortIds),
});

/** The view state that a URL's search describes, for the job orders route's validateSearch. */
export function jobOrdersSearch(raw: Record<string, unknown>): JobOrdersSearch {
  return defined(searchKeys.parse(raw));
}

const plantSortIds = [
  'start',
  'end',
  'machine',
  'name',
  'sequence',
  'job',
  'deadline',
  'plannedEnd',
  'lateBy',
] as const;
export const plantJobStatuses = ['planned', 'active', 'paused', 'finished', 'cancelled'] as const;
// Route validation runs before the shell identifies an example plant. Each screen
// validates the shared URL again against the statuses and sorts its source supports.
const sharedKeys = searchKeys.extend({
  status: commaList(z.enum([...jobOrderStatusValues, ...plantJobStatuses])),
  sort: sortKeys([...jobOrdersSortIds, ...plantSortIds] as const),
});

export function sharedJobsSearch(raw: Record<string, unknown>) {
  const { source: _, ...live } = plantJobsSearch(raw);
  return { ...live, ...defined(sharedKeys.parse(raw)) };
}

export const plantJobFilterLimit = 2000;
const plantFilters = z.object({
  tab: z.literal('workload').optional().catch(undefined),
  week: z.iso
    .date()
    .refine((date) => date >= '0002-01-01' && date < '9999-01-01')
    .optional()
    .catch(undefined),
  group: searchKeys.shape.group,
  q: searchText,
  late: lateOnlyKey,
  equipment: commaList(z.union([z.uuid(), z.literal('none')])),
  article: commaList(z.uuid()),
  status: commaList(z.enum(plantJobStatuses)),
  sort: sortKeys(plantSortIds),
});

export function plantJobsSearch(raw: Record<string, unknown>) {
  const { page, after, before } = orderPageSearch(raw);
  const { equipment, article, sort, ...rest } = plantFilters.parse(raw);
  const ids = (values?: string[]) => {
    const unique = new Set(values?.map((id) => id.toLowerCase()));
    return unique.size > 0 && unique.size <= plantJobFilterLimit ? [...unique] : undefined;
  };
  return defined({
    source: 'plant' as const,
    page,
    after,
    before,
    ...rest,
    equipment: ids(equipment),
    article: ids(article),
    sort: sort === 'start' ? undefined : sort,
  });
}

/** The column and direction of a view's sort; the default, Start ascending, without a key. */
export function sortOf(search: JobOrdersSearch): {
  readonly id: JobOrdersSortId;
  readonly desc: boolean;
} {
  return listSortOf<JobOrdersSortId>(search, defaultSort);
}

/** The view sorted on a column; the default sort leaves the key out. */
export function sortedBy(
  search: JobOrdersSearch,
  sort: { readonly id: string; readonly desc: boolean },
): JobOrdersSearch {
  return sortedListBy<JobOrdersSearch, JobOrdersSortId>(search, sort, defaultSort);
}
