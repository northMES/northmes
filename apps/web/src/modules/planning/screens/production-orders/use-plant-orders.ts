// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient } from '@apollo/client/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { onlyArticleDenied } from '../../order-read-error.ts';
import {
  type PlantOrder,
  PlantProductionOrders,
  type PlantProductionOrdersQuery,
} from './plant-production-orders.graphql.ts';

interface Orders {
  rows: PlantOrder[];
  permissions: readonly string[];
  clockOffset: number;
}

// The connection filters by number only. Publish the rows together so article and
// status counts never describe just the first page.
export function usePlantOrders() {
  const client = useApolloClient();
  const [result, setResult] = useState<{ data?: Orders; error?: unknown }>({});
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const seen = new Set<string>();
    const rows: PlantOrder[] = [];
    let total: number | undefined;
    let after: string | undefined;
    let permissions: readonly string[] | undefined;
    let clockOffset: number | undefined;
    try {
      while (!signal.aborted) {
        const { data, error }: { data?: PlantProductionOrdersQuery; error?: unknown } =
          await client.query({
            query: PlantProductionOrders,
            variables: { after },
            fetchPolicy: 'no-cache',
            errorPolicy: 'all',
            context: { queryDeduplication: false, fetchOptions: { signal } },
          });
        if (signal.aborted) return;
        if (error && !onlyArticleDenied(error)) throw error;
        if (!data) throw new Error('Orders unavailable');
        const access = data.coreViewer.plantPermissions;
        permissions ??= access;
        if (
          permissions.length !== access.length ||
          permissions.some((key) => !access.includes(key))
        )
          throw new Error('Permissions changed while loading orders');
        const { edges, totalCount, pageInfo } = data.planningProductionOrderList;
        total ??= totalCount;
        for (const { node } of edges) {
          if (node.lateFacts?.asOf) clockOffset ??= Date.parse(node.lateFacts.asOf) - Date.now();
          rows.push(node);
          seen.add(node.id);
        }
        if (total !== totalCount || seen.size !== rows.length || rows.length > total)
          throw new Error('Orders changed while loading');
        if (!pageInfo.hasNextPage) {
          if (rows.length !== total) throw new Error('Incomplete order list');
          setResult({ data: { rows, permissions, clockOffset: clockOffset ?? 0 } });
          return;
        }
        if (!edges.length || !pageInfo.endCursor || pageInfo.endCursor === after)
          throw new Error('Invalid order page');
        after = pageInfo.endCursor;
      }
    } catch (error) {
      if (!signal.aborted) setResult({ error });
    }
  }, [client]);
  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);
  return { ...result, load };
}
