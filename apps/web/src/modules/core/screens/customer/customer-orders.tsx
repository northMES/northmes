// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { ForbiddenRegion } from '../../no-access.tsx';
import { CustomerOrderHistory } from './customer-order-history.graphql.ts';

export function CustomerOrders({ customerId }: { customerId: string }) {
  const { plant } = useShell();
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors.at(-1);
  const { data, error, loading, refetch } = useQuery(CustomerOrderHistory, {
    variables: { customerId, ...(after && { after }) },
    fetchPolicy: 'no-cache',
  });
  const result = data?.planningCustomerOrders;
  const page =
    !error && !loading && result?.edges.every(({ node }) => node.customerId === customerId)
      ? result
      : undefined;
  const next = page?.pageInfo.hasNextPage && page.pageInfo.endCursor;
  return (
    <PageSection title="Customer orders">
      {isForbidden(error) ? (
        <ForbiddenRegion
          title="You cannot see customer orders"
          permission="planning.customerOrder:read"
          plant={plant}
        />
      ) : loading ? (
        <p role="status">Loading customer orders…</p>
      ) : !page ? (
        <div role="alert">
          <p>Could not load customer orders.</p>
          <Button variant="outline" onClick={() => void refetch().catch(() => undefined)}>
            Try again
          </Button>
        </div>
      ) : page.edges.length === 0 ? (
        <p>{after ? 'No more customer orders.' : 'No customer orders for this customer.'}</p>
      ) : (
        <ul className="divide-y">
          {page.edges.map(({ node }) => (
            <li key={node.id} className="flex flex-wrap items-center gap-x-4">
              <Link
                className="inline-flex min-h-(--nm-target-min) items-center font-mono text-link underline underline-offset-2"
                to={
                  planningLinks.customerOrders.customerOrder(
                    { plant, customerOrderId: node.id },
                    { source: 'plant' },
                  ).href
                }
              >
                {node.number}
              </Link>
              {node.customerOwnNumber && (
                <span>
                  Customer reference: <span>{node.customerOwnNumber}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!isForbidden(error) && (after || next) && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={!after || loading}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            Previous orders
          </Button>
          <span role="status">Page {cursors.length + 1}</span>
          <Button
            variant="outline"
            disabled={!next}
            onClick={() => next && setCursors([...cursors, next])}
          >
            Next orders
          </Button>
        </div>
      )}
    </PageSection>
  );
}
