// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { PlanningLinkChildProductionOrder } from './link-child-production-order.graphql.ts';
import { PlanningOrderLinks, type PlanningOrderLinksQuery } from './order-links.graphql.ts';
import type { PlantOrderDetailsQuery } from './plant-order.graphql.ts';

type Order = PlanningOrderLinksQuery['planningOrderLinks']['edges'][number]['node'];

// Historical orders can share a number even when they appear on different pages.
const label = (order: Order) => `${order.number} (${order.id})`;

function useLinkPage(orderId: string, parents: boolean, skip = false) {
  const [search, setSearch] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const { data, error, loading, refetch } = useQuery(PlanningOrderLinks, {
    variables: { orderId, parents, search, after: cursors.at(-1) ?? null },
    skip,
    fetchPolicy: 'no-cache',
  });
  const page = data?.planningOrderLinks;
  const next = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  const noun = parents ? 'parents' : 'children';
  const notice = error ? `Could not load ${noun}.` : loading ? `Loading ${noun}…` : undefined;
  useVisibleAnnouncement(skip ? undefined : notice, error ? 'assertive' : 'polite');
  return {
    search,
    changeSearch: (text: string) => {
      setSearch(text);
      setCursors([]);
    },
    orders: page?.edges.map((e) => e.node) ?? [],
    ready: !!page && !loading && !error,
    controls: error ? (
      <div>
        {notice}{' '}
        <Button variant="outline" onClick={() => void refetch()}>
          Retry {noun}
        </Button>
      </div>
    ) : loading ? (
      <span>{notice}</span>
    ) : (
      (cursors.length > 0 || next) && (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            disabled={!cursors.length}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            Previous {noun}
          </Button>
          <span>Page {cursors.length + 1}</span>
          <Button
            variant="outline"
            disabled={!next}
            onClick={() => {
              if (next) setCursors([...cursors, next]);
            }}
          >
            Next {noun}
          </Button>
        </div>
      )
    ),
  };
}

export function OrderLinks({
  order,
  editable,
  reload,
}: {
  readonly order: NonNullable<PlantOrderDetailsQuery['planningProductionOrder']>;
  readonly editable: boolean;
  readonly reload: () => Promise<unknown>;
}) {
  const { plant } = useShell();
  const field = useId();
  const searchId = useId();
  const [selected, setSelected] = useState('');
  const [save, { loading, error, reset }] = useMutation(PlanningLinkChildProductionOrder);
  const parent = order.parentOrder;
  const children = useLinkPage(order.id, false);
  const parents = useLinkPage(order.id, true, !editable);
  const choices = parents.orders;
  const failure = !error
    ? undefined
    : hasErrorCode(error, 'core.version_conflict')
      ? 'The order has changed. Reload before editing.'
      : hasErrorCode(error, 'planning.production_order.link_cycle')
        ? 'That link would create a cycle. Choose another parent.'
        : 'Could not save the parent. Reload and try again.';
  useVisibleAnnouncement(failure, 'assertive');
  const link = (o: Order) => (
    <Link
      className="text-link underline underline-offset-2 [overflow-wrap:anywhere]"
      to={planningLinks.orders.order({ plant, orderId: o.id }, { source: 'plant' }).href}
    >
      {label(o)}
    </Link>
  );

  async function change(parentOrderId: string | null) {
    try {
      await save({
        variables: {
          input: {
            id: order.id,
            expectedVersion: order.version,
            ...(parentOrderId ? { parentOrderId } : { clear: true }),
          },
        },
      });
      announce(
        parentOrderId
          ? parent
            ? 'Parent order changed.'
            : 'Parent order linked.'
          : 'Parent order unlinked.',
      );
      await reload();
    } catch {
      // Mutation errors appear here. The page handles a failed reload.
    }
  }
  return (
    <section aria-label="Order links" className="grid gap-3 text-sm">
      <h2 className="font-medium">Order links</h2>
      <p>Parent: {parent ? link(parent) : 'No parent'}</p>
      <div className="flex flex-wrap gap-2">
        Child orders:{' '}
        {children.ready &&
          (children.orders.length
            ? children.orders.map((child) => <span key={child.id}>{link(child)}</span>)
            : 'None')}
        {children.controls}
      </div>
      {editable && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-0 gap-1">
            <label htmlFor={searchId}>Search parent orders</label>
            <SearchField
              id={searchId}
              label="Search parent orders"
              value={parents.search}
              onSearch={(text) => {
                setSelected('');
                parents.changeSearch(text);
              }}
            />
          </div>
          {parents.ready && choices.length > 0 && (
            <>
              <div className="grid min-w-0 gap-1">
                <label htmlFor={field}>Parent order</label>
                <NativeSelect
                  className="max-w-full"
                  id={field}
                  disabled={loading}
                  value={choices.some((o) => o.id === selected) ? selected : ''}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <NativeSelectOption value="">Choose an order</NativeSelectOption>
                  {choices.map((o) => (
                    <NativeSelectOption key={o.id} value={o.id}>
                      {label(o)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <Button
                disabled={loading || !choices.some((o) => o.id === selected)}
                onClick={() => void change(selected)}
              >
                {parent ? 'Change parent' : 'Link parent'}
              </Button>
            </>
          )}
          {parent && (
            <Button variant="outline" disabled={loading} onClick={() => void change(null)}>
              Unlink parent
            </Button>
          )}
          {parents.ready && !choices.length && <p>No eligible orders match.</p>}
          {parents.controls}
        </div>
      )}
      {failure && (
        <div>
          {failure}
          <Button
            variant="outline"
            onClick={() => {
              reset();
              void reload();
            }}
          >
            Reload order
          </Button>
        </div>
      )}
    </section>
  );
}
