// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { coreLinks, customerFields } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { useZodForm } from '../../../../ui/lib/use-zod-form.ts';
import { CustomerForm, type CustomerValues } from '../../components/customer-form/index.ts';
import { CoreCustomer } from '../../customer.graphql.ts';
import { showRegisterSaveError } from '../../master-data/register-save-error.ts';
import { noAccessState } from '../../no-access.tsx';
import { useViewer } from '../../use-viewer.ts';
import { CoreCreateCustomer } from './create-customer.graphql.ts';

export function NewCustomerScreen() {
  const { plant } = useShell();
  const viewer = useViewer();
  const navigate = useNavigate();
  const [id] = useState(() => uuidv7());
  const form = useZodForm(customerFields, { defaultValues: { code: '', name: '' } });
  const [create] = useMutation(CoreCreateCustomer, {
    update(cache, { data }) {
      if (!data) return;
      cache.writeQuery({
        query: CoreCustomer,
        variables: { id },
        data: { coreCustomer: data.coreCreateCustomer },
      });
      cache.evict({ fieldName: 'coreCustomers' });
      cache.gc();
    },
  });
  const save = async (values: CustomerValues) => {
    try {
      const { data } = await create({ variables: { input: { id, ...values } } });
      if (!data) return;
      const saved = data.coreCreateCustomer;
      if (saved.code !== values.code || saved.name !== values.name) {
        form.setError('root.server', {
          type: 'server',
          message: `An earlier attempt created customer ${saved.code} (${saved.name}). Your latest entries are kept here. Copy them before leaving, then open the saved customer to edit it.`,
        });
        return;
      }
      announce(`Customer ${saved.code} created`);
      await navigate({
        to: coreLinks.customers.customer({ plant, customerId: id }).href,
        replace: true,
        ignoreBlocker: true,
      });
    } catch (error) {
      showRegisterSaveError(form, error, values, {
        forbidden: 'You cannot create customers at this company.',
      });
    }
  };
  const back = coreLinks.customers({ plant }).href;
  const permission = 'core.customer:create';
  let state: PageState = { status: 'ready' };
  if (viewer.error)
    state = {
      status: 'error',
      title: 'Could not open New customer',
      error: viewer.error,
      onRetry: viewer.retry,
    };
  else if (!viewer.loaded) state = { status: 'loading' };
  else if (!viewer.canAtCompany(permission))
    state = noAccessState('New customer', permission, 'the company', 'a company admin');
  return (
    <PageFrame title="New customer" crumbs={[{ label: 'Customers', href: back }]} state={state}>
      {state.status === 'ready' && <CustomerForm form={form} onSave={save} cancelHref={back} />}
    </PageFrame>
  );
}
