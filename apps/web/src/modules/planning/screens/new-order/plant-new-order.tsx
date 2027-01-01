// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { StockOrderEntry } from '../release-orders/index.ts';
import { StockOrderAccess } from './stock-order-access.graphql.ts';

function gatedSearch(search: object) {
  return Object.hasOwn(search, 'preview') || Object.hasOwn(search, 'line');
}

export function PlantNewOrder() {
  const { plant } = useShell();
  const { search } = useLocation();
  if (gatedSearch(search))
    return (
      <PageFrame title="New production order">
        <p>Previews and customer order lines are unavailable for live stock orders.</p>
        <Link
          className="text-link underline"
          to={planningLinks.orders.new({ plant }).href}
          search={{ source: 'plant' }}
        >
          Open live stock order form
        </Link>
      </PageFrame>
    );
  return <StockOrderPage plant={plant} />;
}

function StockOrderPage({ plant }: { readonly plant: string }) {
  const navigate = useNavigate();
  const [created, setCreated] = useState<{ number: string; id: string }>();
  const [dirty, setDirty] = useState(false);
  const { data, loading, error, refetch } = useQuery(StockOrderAccess, { fetchPolicy: 'no-cache' });
  const viewer = data?.coreViewer;
  const plantId = viewer?.plants[0]?.plantId;
  const allowed = [
    'planning.productionOrder:read',
    'planning.productionOrder:create',
    'core.routing:read',
    'core.article:read',
  ].every((key) => viewer?.plantPermissions.includes(key));
  let state: PageState = { status: 'ready' };
  if (loading) state = { status: 'loading' };
  else if (error)
    state = { status: 'error', title: 'Could not load permissions', error, onRetry: refetch };
  return (
    <PageFrame title="New production order" state={state}>
      {loading ? (
        <p>Loading permissions…</p>
      ) : !allowed || !plantId || !viewer ? (
        <p>You cannot create stock orders at this plant.</p>
      ) : created ? (
        <div>
          <p>Order {created.number} was created.</p>
          <Link
            className="text-link underline"
            to={
              planningLinks.orders.order({ plant, orderId: created.id }, { source: 'plant' }).href
            }
          >
            Open order {created.number}
          </Link>
        </div>
      ) : (
        <FormSection title="Stock order">
          <p>
            Use plant time. Leave the time blank to follow the plant rule. After saving, release the
            order in{' '}
            <Link className="text-link underline" to={planningLinks.release({ plant }).href}>
              Release orders
            </Link>
            .
          </p>
          <p>
            To supply a customer order, allocate this order from the customer line after saving.
          </p>
          <UnsavedChangesGuard when={dirty} leavesForm={gatedSearch} />
          <div className="max-w-xl" onChange={() => setDirty(true)}>
            <StockOrderEntry
              key={`${viewer.userId}:${plantId}`}
              recoveryKey={`northmes.stock-order:${viewer.userId}:${plantId}`}
              close={() =>
                void navigate({ to: planningLinks.orders({ plant }, { source: 'plant' }).href })
              }
              created={(number, id) => setCreated({ number, id })}
            />
          </div>
        </FormSection>
      )}
      <Link
        className="text-link underline"
        to={planningLinks.orders({ plant }, { source: 'plant' }).href}
      >
        Back to production orders
      </Link>
    </PageFrame>
  );
}
