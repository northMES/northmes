// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { coreLinks, customerFields } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { z } from 'zod';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { useZodForm } from '../../../../ui/lib/use-zod-form.ts';
import { CustomerForm, type CustomerValues } from '../../components/customer-form/index.ts';
import { CoreCustomer, type Customer } from '../../customer.graphql.ts';
import { showRegisterSaveError } from '../../master-data/register-save-error.ts';
import { noAccessState, readForbiddenState } from '../../no-access.tsx';
import { useViewer } from '../../use-viewer.ts';
import { CoreUpdateCustomer } from './update-customer.graphql.ts';

function EditForm({ customer, back }: { readonly customer: Customer; readonly back: string }) {
  const navigate = useNavigate();
  const client = useApolloClient();
  const expectedVersion = useRef(customer.version);
  const [conflict, setConflict] = useState(false);
  const form = useZodForm(customerFields, {
    defaultValues: { code: customer.code, name: customer.name },
  });
  const [update] = useMutation(CoreUpdateCustomer, {
    update(cache) {
      cache.evict({ fieldName: 'coreCustomers' });
      cache.evict({ fieldName: 'coreCustomerByCode' });
      cache.gc();
    },
  });
  const save = async (values: CustomerValues) => {
    setConflict(false);
    try {
      const { data } = await update({
        variables: {
          input: { id: customer.id, expectedVersion: expectedVersion.current, ...values },
        },
      });
      if (!data) return;
      announce(`Customer ${data.coreUpdateCustomer.code} saved`);
      await navigate({ to: back, replace: true, ignoreBlocker: true });
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) setConflict(true);
      else
        showRegisterSaveError(form, error, values, {
          forbidden: 'You cannot edit customers at this company.',
        });
    }
  };
  const reload = async () => {
    const saved = await client
      .query({ query: CoreCustomer, variables: { id: customer.id }, fetchPolicy: 'network-only' })
      .then(({ data }) => data?.coreCustomer)
      .catch(() => undefined);
    if (!saved || saved.archivedAt !== null) {
      const message = saved
        ? 'This customer is archived. Your entries are kept. Ask a company admin to restore it, then reload the customer.'
        : 'Could not reload the customer. Your entries are kept. Try again.';
      form.setError('root.server', { type: 'server', message });
      announce(message);
      return;
    }
    // Archive and restore advance the version even when both fields stayed the same.
    // Reuse the draft only when it was based on exactly the values we just read.
    const original = form.formState.defaultValues;
    expectedVersion.current = saved.version;
    if (original?.code === saved.code && original.name === saved.name) {
      form.clearErrors('root.server');
      announce('Customer reloaded. Your entries are kept.');
    } else {
      form.reset({ code: saved.code, name: saved.name });
      announce('Customer reloaded with the saved number and name.');
    }
    setConflict(false);
    document.getElementById(fieldId('code'))?.focus();
  };
  return (
    <CustomerForm
      form={form}
      onSave={save}
      cancelHref={back}
      onReload={conflict ? reload : undefined}
    />
  );
}

export function EditCustomerScreen() {
  const { plant } = useShell();
  const { customerId = '' } = useParams({ strict: false });
  const viewer = useViewer();
  const valid = z.uuid().safeParse(customerId).success;
  const { data, error, refetch } = useQuery(CoreCustomer, {
    variables: { id: customerId },
    skip: !valid,
    // A conflict reload updates the detail cache. Keep the editor mounted when that
    // answer is archived, so the draft and its unsaved changes guard survive.
    fetchPolicy: 'no-cache',
  });
  const customer = valid ? data?.coreCustomer : null;
  const back = coreLinks.customers.customer({ plant, customerId }).href;
  const permission = 'core.customer:update';
  let state: PageState = { status: 'ready' };
  if (isForbidden(error)) state = readForbiddenState('customers', 'this company');
  else if (error || viewer.error)
    state = {
      status: 'error',
      title: 'Could not open Edit customer',
      error: error ?? viewer.error,
      onRetry: () => Promise.all([viewer.retry(), valid && refetch()]),
    };
  else if (!viewer.loaded || customer === undefined) state = { status: 'loading' };
  else if (!viewer.canAtCompany(permission))
    state = noAccessState('Edit customer', permission, 'the company', 'a company admin');
  else if (!customer)
    state = {
      status: 'empty',
      title: 'Customer not found',
      description: 'Check the customer link.',
    };
  else if (customer.archivedAt !== null)
    state = {
      status: 'empty',
      title: 'Customer archived',
      description: 'Restore this customer before editing it.',
    };
  return (
    <PageFrame
      title="Edit customer"
      crumbs={[
        { label: 'Customers', href: coreLinks.customers({ plant }).href },
        ...(customer ? [{ label: customer.name, href: back }] : []),
      ]}
      state={state}
    >
      {state.status === 'ready' && customer && (
        <EditForm key={customer.id} customer={customer} back={back} />
      )}
    </PageFrame>
  );
}
