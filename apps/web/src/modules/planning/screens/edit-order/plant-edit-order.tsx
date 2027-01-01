// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { z } from 'zod';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { OrderDeadline } from '../release-orders/index.ts';
import { EditableProductionOrder } from './editable-production-order.graphql.ts';

export function PlantEditOrder({ orderId }: { readonly orderId: string }) {
  const { plant } = useShell();
  const { data, loading, error, refetch } = useQuery(EditableProductionOrder, {
    variables: { id: orderId },
    skip: !z.uuid().safeParse(orderId).success,
    fetchPolicy: 'network-only',
  });
  const order = data?.planningProductionOrder;
  const permissions = data?.coreViewer.plantPermissions;
  const back = (
    <Link
      className="text-link underline"
      to={planningLinks.orders({ plant }, { source: 'plant' }).href}
    >
      Back to production orders
    </Link>
  );
  let state: PageState = { status: 'ready' };
  if (loading) state = { status: 'loading' };
  else if (
    isForbidden(error) ||
    (order &&
      (!permissions?.includes('planning.productionOrder:read') ||
        !permissions.includes('planning.productionOrder:update')))
  )
    state = {
      status: 'empty',
      description: 'You cannot edit production orders at this plant.',
      action: back,
    };
  else if (error)
    state = { status: 'error', title: 'Could not load the order', error, onRetry: () => refetch() };
  else if (!order)
    state = {
      status: 'empty',
      description: 'This order does not exist or you cannot see it.',
      action: back,
    };
  return (
    <PageFrame title={order ? `Edit order ${order.number}` : 'Edit production order'} state={state}>
      {loading && <p>Loading production order…</p>}
      {state.status === 'ready' && order && (
        <>
          <FormSection title="Deadline">
            <OrderDeadline order={order} rule={data?.planningDeadlineRule} editable />
            <p>Priority: {order.priority ?? 'Unassigned'} (read-only)</p>
            <p>
              Only the deadline can be changed here. Article, quantity, priority, earliest start,
              board color and notes cannot be edited.
            </p>
          </FormSection>
          <Link
            className="text-link underline"
            to={planningLinks.orders.order({ plant, orderId }, { source: 'plant' }).href}
          >
            Back to order {order.number}
          </Link>
        </>
      )}
    </PageFrame>
  );
}
