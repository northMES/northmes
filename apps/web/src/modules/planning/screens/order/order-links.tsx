// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { PlanningLinkChildProductionOrder } from './link-child-production-order.graphql.ts';
import type { PlantOrderDetailsQuery } from './plant-order.graphql.ts';

type Order = PlantOrderDetailsQuery['planningProductionOrders'][number];

export function OrderLinks({
  order,
  orders,
  editable,
  reload,
}: {
  readonly order: NonNullable<PlantOrderDetailsQuery['planningProductionOrder']>;
  readonly orders: readonly Order[];
  readonly editable: boolean;
  readonly reload: () => Promise<unknown>;
}) {
  const { plant } = useShell();
  const field = useId();
  const [selected, setSelected] = useState('');
  const [save, { loading, error, reset }] = useMutation(PlanningLinkChildProductionOrder);
  const parent = orders.find((o) => o.id === order.parentOrderId);
  const children = orders.filter((o) => o.parentOrderId === order.id);
  const byParent = Map.groupBy(orders, (o) => o.parentOrderId);
  const excluded = new Set([order.id]);
  for (const id of excluded) {
    for (const child of byParent.get(id) ?? []) excluded.add(child.id);
  }
  const choices = orders.filter((o) => !excluded.has(o.id) && o.id !== order.parentOrderId);
  const numbers = new Set<string>();
  const repeated = new Set<string>();
  for (const o of orders) {
    if (numbers.has(o.number)) repeated.add(o.number);
    numbers.add(o.number);
  }
  const label = (o: Order) => (repeated.has(o.number) ? `${o.number} (${o.id})` : o.number);
  const link = (o: Order) => (
    <Link
      className="text-link underline underline-offset-2"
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
      await reload();
    } catch {
      // Mutation errors appear here. The page handles a failed reload.
    }
  }
  return (
    <section aria-label="Order links" className="grid gap-3 text-sm">
      <h2 className="font-medium">Order links</h2>
      <p aria-live="polite">Parent: {parent ? link(parent) : 'No parent'}</p>
      <div className="flex flex-wrap gap-2">
        Child orders:{' '}
        {children.length
          ? children.map((child) => <span key={child.id}>{link(child)}</span>)
          : 'None'}
      </div>
      {editable && (
        <div className="flex flex-wrap items-end gap-2">
          {choices.length > 0 && (
            <>
              <div className="grid min-w-0 gap-1">
                <label htmlFor={field}>Parent order</label>
                <NativeSelect
                  className="max-w-full"
                  id={field}
                  disabled={loading}
                  value={selected}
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
          {!parent && !choices.length && <p>No other eligible orders at this plant.</p>}
        </div>
      )}
      {error && (
        <div role="alert">
          {hasErrorCode(error, 'core.version_conflict')
            ? 'The order has changed. Reload before editing.'
            : hasErrorCode(error, 'planning.production_order.link_cycle')
              ? 'That link would create a cycle. Choose another parent.'
              : 'Could not save the parent. Reload and try again.'}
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
