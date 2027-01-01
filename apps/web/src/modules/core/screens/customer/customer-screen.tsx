// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ApolloCache } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useParams } from '@tanstack/react-router';
import { z } from 'zod';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { CoreCustomer, type Customer } from '../../customer.graphql.ts';
import { useCustomerPreview } from '../../customers-source-context.ts';
import { RegisterArchiveActions } from '../../master-data/register-archive-actions.tsx';
import { readForbiddenState } from '../../no-access.tsx';
import { useViewer } from '../../use-viewer.ts';
import { CoreArchiveCustomer } from './archive-customer.graphql.ts';
import { CoreCustomerByCode } from './customer-by-code.graphql.ts';
import { CustomerOrders } from './customer-orders.tsx';
import { CustomerPreview } from './customer-preview.tsx';
import { CoreRestoreCustomer } from './restore-customer.graphql.ts';

function ArchiveActions({ customer }: { readonly customer: Customer }) {
  const options = {
    update(cache: ApolloCache) {
      cache.evict({ fieldName: 'coreCustomers' });
      cache.gc();
    },
  };
  const [archive] = useMutation(CoreArchiveCustomer, options);
  const [restore] = useMutation(CoreRestoreCustomer, options);
  const variables = { input: { id: customer.id, expectedVersion: customer.version } };
  return (
    <RegisterArchiveActions
      label="customer"
      code={customer.code}
      archived={customer.archivedAt !== null}
      archive={() => archive({ variables })}
      restore={() => restore({ variables })}
      archiveDescription="The customer disappears from the active list at every plant. Its number stays reserved."
      restoreDescription="Every plant will see this customer in the active list again."
      forbidden={(verb) => `You cannot ${verb} customers at this company.`}
    />
  );
}

function CustomerDetail() {
  const { plant } = useShell();
  const viewer = useViewer();
  const { customerId = '' } = useParams({ strict: false });
  // A number is at most 32 characters, so a canonical UUID never names a number.
  const byId = z.uuid().safeParse(customerId).success;
  const current = useQuery(CoreCustomer, {
    variables: { id: customerId },
    skip: !byId,
    fetchPolicy: 'network-only',
  });
  const legacy = useQuery(CoreCustomerByCode, {
    variables: { code: customerId },
    skip: byId,
    fetchPolicy: 'network-only',
  });
  const customer = byId ? current.data?.coreCustomer : legacy.data?.coreCustomerByCode;
  const { error, refetch } = byId ? current : legacy;
  const back = coreLinks.customers({ plant }).href;
  let state: PageState = { status: 'ready' };
  if (isForbidden(error)) state = readForbiddenState('customers', 'this company');
  else if (error || viewer.error)
    state = {
      status: 'error',
      title: 'Could not load the customer',
      error: error ?? viewer.error,
      onRetry: () => Promise.all([viewer.retry(), refetch()]),
    };
  else if (customer === undefined || !viewer.loaded) state = { status: 'loading' };
  else if (customer === null)
    state = {
      status: 'empty',
      title: 'This customer does not exist or you cannot see it',
      description: 'The number may have changed, or the customer belongs to another company.',
      action: (
        <Link to={back} className={buttonVariants({ variant: 'outline' })}>
          Back to Customers
        </Link>
      ),
    };
  const row = state.status === 'ready' ? customer : null;
  return (
    <PageFrame
      title={row?.name ?? 'Customer'}
      crumbs={[{ label: 'Customers', href: back }]}
      state={state}
      actions={
        row ? (
          <>
            {viewer.can('planning.customerOrder:read') && (
              <Link
                className={buttonVariants({ variant: 'outline' })}
                to={planningLinks.customerOrders({ plant }).href}
                search={{ source: 'plant', customer: row.id }}
              >
                View customer orders
              </Link>
            )}
            {row.archivedAt === null && viewer.canAtCompany('core.customer:update') && (
              <Link
                className={buttonVariants({ variant: 'outline' })}
                to={coreLinks.customers.customer.edit({ plant, customerId: row.id }).href}
              >
                Edit
              </Link>
            )}
            {viewer.canAtCompany('core.customer:archive') && <ArchiveActions customer={row} />}
          </>
        ) : undefined
      }
    >
      {row && (
        <PageSection title="Customer">
          {row.archivedAt !== null && <StatusBadge tone="neutral">Archived</StatusBadge>}
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt>Customer number</dt>
              <dd className="font-mono">{row.code}</dd>
            </div>
            <div>
              <dt>Name</dt>
              <dd>{row.name}</dd>
            </div>
          </dl>
        </PageSection>
      )}
      {row && viewer.can('planning.customerOrder:read') && (
        <CustomerOrders key={`${plant}:${row.id}`} customerId={row.id} />
      )}
    </PageFrame>
  );
}

export function CustomerScreen() {
  return useCustomerPreview() ? <CustomerPreview /> : <CustomerDetail />;
}
