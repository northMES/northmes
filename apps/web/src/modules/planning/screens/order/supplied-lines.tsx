// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { SuppliedLines } from './supplied-lines.graphql.ts';

export function SuppliedCustomerLines({
  showCustomer,
  orderId,
  quantity,
}: {
  readonly orderId: string;
  readonly showCustomer: boolean;
  readonly quantity: (value: string) => string;
}) {
  const { plant } = useShell();
  const [cursors, setCursors] = useState<string[]>([]);
  const { data, error, loading, refetch } = useQuery(SuppliedLines, {
    variables: { productionOrderId: orderId, after: cursors.at(-1) ?? null, showCustomer },
    fetchPolicy: 'no-cache',
  });
  const page = data?.planningProductionOrderDemands;
  const next = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  const status = error
    ? 'Could not load supplied lines.'
    : loading || !page
      ? 'Loading supplied lines…'
      : !page.edges.length
        ? cursors.length
          ? 'No more supplied lines.'
          : 'This order supplies no customer lines.'
        : cursors.length || next
          ? `Supplied lines, page ${cursors.length + 1}`
          : undefined;
  useVisibleAnnouncement(status, error ? 'assertive' : 'polite');
  return (
    <section className="grid gap-3">
      <h2 className="text-base font-semibold">Supplied customer lines</h2>
      {error ? (
        <div>
          {status}{' '}
          <Button variant="outline" onClick={() => void refetch().catch(() => undefined)}>
            Retry supplied lines
          </Button>
        </div>
      ) : loading || !page?.edges.length ? (
        <p>{status}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card text-sm">
          {page.edges.map(({ node }) => (
            <li key={node.id} className="flex flex-wrap justify-between gap-2 p-3">
              {showCustomer && node.customer && (
                <span className="wrap-anywhere font-semibold">
                  {node.customer.name} ({node.customer.code})
                </span>
              )}
              <Link
                className="wrap-anywhere text-link underline"
                to={
                  planningLinks.customerOrders.customerOrder(
                    { plant, customerOrderId: node.customerOrderId },
                    { source: 'plant' },
                  ).href
                }
              >
                {node.customerOrderNumber}, line {node.lineNumber}
              </Link>
              <span className="ml-auto text-right tabular-nums">{quantity(node.quantity)}</span>
            </li>
          ))}
        </ul>
      )}
      {(cursors.length > 0 || next) && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={loading || !cursors.length}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            Previous supplied lines
          </Button>
          <span>Page {cursors.length + 1}</span>
          <Button
            variant="outline"
            disabled={loading || !next}
            onClick={() => {
              if (next) setCursors([...cursors, next]);
            }}
          >
            Next supplied lines
          </Button>
        </div>
      )}
    </section>
  );
}
