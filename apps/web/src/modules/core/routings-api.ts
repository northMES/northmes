// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ApolloClient } from '@apollo/client';
import { isForbidden } from '../../ui/lib/graphql-errors.ts';
import { CoreOperationTools } from './operation-tools.graphql.ts';
import { CoreRoutingEquipment } from './routing-equipment.graphql.ts';
import { CoreRoutingOperations } from './routing-operations.graphql.ts';
import { CoreRoutings } from './routings.graphql.ts';
import { RoutingsForbidden, type RoutingsSource } from './routings-data.ts';

interface Page<T> {
  readonly edges: readonly { readonly node: T }[];
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor?: string | null };
}

function next(page: Page<unknown>) {
  if (!page.pageInfo.hasNextPage) return undefined;
  if (!page.pageInfo.endCursor) throw new Error('Missing routing cursor');
  return page.pageInfo.endCursor;
}

async function all<T>(read: (after: string | undefined) => Promise<Page<T> | undefined>) {
  const rows: T[] = [];
  let after: string | undefined;
  do {
    const page = await read(after);
    if (!page) throw new Error('Missing routing data');
    rows.push(...page.edges.map(({ node }) => node));
    after = next(page);
  } while (after);
  return rows;
}

export function readOperations(client: ApolloClient, articleId: string) {
  return all(
    async (after) =>
      (
        await client.query({
          query: CoreRoutingOperations,
          variables: { articleId, after },
          fetchPolicy: 'no-cache',
        })
      ).data?.coreRoutingOperations,
  );
}

export function routingsApi(client: ApolloClient, slug: string): RoutingsSource {
  return {
    async load({ articleNumber, detail, after }) {
      try {
        const { data } = await client.query({
          query: CoreRoutings,
          variables: { articleNumber, after },
          fetchPolicy: 'no-cache',
        });
        if (!data) throw new Error('Missing routings');
        const routings = data.coreRoutings.edges.map(({ node }) => node);
        const snapshot = {
          persisted: true as const,
          plant: { slug },
          routings,
          next: next(data.coreRoutings),
        };
        const articleId = routings.find((row) => row.articleNumber === articleNumber)?.articleId;
        if (!detail || !articleId) return snapshot;
        if (detail === 'operations')
          return { ...snapshot, operations: await readOperations(client, articleId) };
        const [operations, machines, tools] = await Promise.all([
          readOperations(client, articleId),
          all(
            async (cursor) =>
              (
                await client.query({
                  query: CoreRoutingEquipment,
                  variables: { articleId, after: cursor },
                  fetchPolicy: 'no-cache',
                })
              ).data?.coreRoutingEquipment,
          ).catch((error: unknown) => {
            if (isForbidden(error)) return 'forbidden' as const;
            throw error;
          }),
          all(
            async (cursor) =>
              (
                await client.query({
                  query: CoreOperationTools,
                  variables: { articleId, after: cursor },
                  fetchPolicy: 'no-cache',
                })
              ).data?.coreOperationTools,
          ).catch((error: unknown) => {
            if (isForbidden(error)) return 'forbidden' as const;
            throw error;
          }),
        ]);
        return { ...snapshot, detail: { operations, machines, tools } };
      } catch (error) {
        if (isForbidden(error)) throw new RoutingsForbidden();
        throw error;
      }
    },
  };
}
