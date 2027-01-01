// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Temporal } from 'temporal-polyfill';
import type { ListFilterField } from '../../components/order-list-toolbar/index.ts';
import { type FacetValue, matches } from '../../order-list-rows.ts';
import { type OrderListSearch, type OrderSortId, sortOf } from '../../order-list-search.ts';
import { plantDateOf } from '../../timeline/time-scale.ts';
import { statusLabel } from '../gantt/gantt-rows.ts';
import type { PlantOrder } from './plant-production-orders.graphql.ts';

function sortValue(row: PlantOrder, id: OrderSortId) {
  switch (id) {
    case 'order':
      return row.number;
    case 'article':
      return row.article?.name;
    case 'priority':
      return row.priority;
    case 'plannedEnd':
      return row.lateFacts?.plannedEndAt ? Date.parse(row.lateFacts.plannedEndAt) : null;
  }
}

export function plantOrderList(
  all: readonly PlantOrder[],
  view: OrderListSearch,
  zone: string,
  showArticles: boolean,
) {
  const asOf = all.find((row) => row.lateFacts)?.lateFacts?.asOf;
  const now = asOf ? Date.parse(asOf) : Date.now();
  const today = plantDateOf(now, zone);
  const tomorrow = Temporal.PlainDate.from(today).add({ days: 1 }).toString();
  // An end-of-shift deadline can fall on the following calendar day.
  const deadlineDays = new Map<PlantOrder, string | null>();
  const day = (row: PlantOrder) => {
    const instant = row.lateFacts?.deadlineAt;
    if (!instant) return row.deadlineDate;
    if (!deadlineDays.has(row)) deadlineDays.set(row, plantDateOf(Date.parse(instant), zone));
    return deadlineDays.get(row);
  };
  const overdue = (row: PlantOrder) =>
    row.lateFacts?.deadlineAt
      ? Date.parse(row.lateFacts.deadlineAt) < now
      : !!row.deadlineDate && row.deadlineDate < today;
  const statuses = new Map<string, FacetValue>();
  const articles = new Map<string, FacetValue>();
  function count(map: Map<string, FacetValue>, value: string, label: string, include: boolean) {
    map.set(value, { value, label, count: (map.get(value)?.count ?? 0) + Number(include) });
  }
  const rows = all.filter((row) => {
    const article = row.article;
    const base =
      matches(view.q, row.number, article?.name ?? '', article?.code ?? '') &&
      (!view.late || row.lateFacts?.late === true) &&
      (!view.due ||
        (view.due === 'overdue'
          ? overdue(row)
          : day(row) === (view.due === 'today' ? today : tomorrow)));
    const statusMatches = !view.status || view.status.some((s) => s === row.status);
    const articleMatches =
      !showArticles || !view.article || view.article.includes(article?.id ?? '');
    count(statuses, row.status, statusLabel(row.status), base && articleMatches);
    if (article)
      count(articles, article.id, `${article.name} (${article.code})`, base && statusMatches);
    return base && statusMatches && articleMatches;
  });
  const fields: ListFilterField[] = [
    {
      key: 'status',
      label: 'Status',
      heading: 'Show orders with these statuses',
      remove: 'Remove the status filter',
      values: [...statuses.values()],
      picked: view.status ?? [],
    },
  ];
  if (showArticles)
    fields.push({
      key: 'article',
      label: 'Article',
      heading: 'Show orders of these articles',
      remove: 'Remove the article filter',
      values: [...articles.values()].sort((a, b) => a.label.localeCompare(b.label)),
      picked: view.article ?? [],
    });
  const sort = sortOf<OrderSortId>(view, 'order');
  rows.sort((a, b) => {
    if (sort.id === 'deadline' && day(a) === day(b)) {
      const left = a.lateFacts?.deadlineAt;
      const right = b.lateFacts?.deadlineAt;
      if (!left || !right) return Number(!left) - Number(!right);
      const difference = Date.parse(left) - Date.parse(right);
      return sort.desc ? -difference : difference;
    }
    const left = sort.id === 'deadline' ? day(a) : sortValue(a, sort.id);
    const right = sort.id === 'deadline' ? day(b) : sortValue(b, sort.id);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    const diff =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right));
    return sort.desc ? -diff : diff;
  });
  return { rows, fields, overdue, sort };
}
