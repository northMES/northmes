// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import {
  dateFormatHint,
  formatNumber,
  parsePlantDate,
  parseQuantity,
} from '@northmes/contracts/format';
import { coreLinks } from '@northmes/core-contracts';
import {
  createCustomerOrder,
  createCustomerOrderLine,
  planningLinks,
  updateCustomerOrder,
  updateCustomerOrderLine,
} from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { usePlantTime } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import {
  SelectField,
  type SelectFieldOption,
} from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { PlanningCreateCustomerOrderLine } from '../../create-customer-line.graphql.ts';
import { PlanningCreateCustomerOrder } from '../../create-customer-order.graphql.ts';
import { OrderArticles } from '../../order-articles.graphql.ts';
import { OrderBuyers } from '../../order-buyers.graphql.ts';
import { PlanningUpdateCustomerOrderLine } from '../../update-customer-line.graphql.ts';
import { PlanningUpdateCustomerOrder } from '../../update-customer-order.graphql.ts';
import { type SavedHeader, type SavedLine, useCustomerAccess } from '../../use-customer-access.ts';
import { type Cursor, OrderPager } from '../order-pager/index.ts';
import { SaveForm } from './save-form.tsx';

type Props = (
  | { mode: 'new' }
  | { mode: 'header'; header: SavedHeader }
  | { mode: 'add'; orderId: string }
  | { mode: 'edit'; line: SavedLine }
) & {
  saved: (id: string) => Promise<void>;
  cancel?: () => void;
  reload?: () => void;
};

function SearchStatus({ children, failed }: { children: string; failed?: boolean }) {
  useVisibleAnnouncement(children, failed ? 'assertive' : 'polite');
  return <p>{children}</p>;
}

function useChoice(matches: SelectFieldOption[], saved?: SelectFieldOption) {
  const [selected, setSelected] = useState(saved);
  const options = [...matches];
  for (const choice of [saved, selected]) {
    if (choice && !options.some((o) => o.value === choice.value)) options.unshift(choice);
  }
  return {
    options,
    value: selected?.value ?? '',
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
      setSelected(options.find((o) => o.value === event.target.value)),
  };
}

export function CustomerEntry(props: Props) {
  const { plant, can, companyCan, source } = useCustomerAccess();
  const presentation = usePresentation();
  const time = usePlantTime();
  const [formats] = useState(presentation);
  const [initialDate] = useState(() =>
    props.mode === 'edit' ? time.formatDate(props.line.expectedDeliveryDate) : '',
  );
  const header = props.mode === 'header' ? props.header : undefined;
  const line = props.mode === 'edit' ? props.line : undefined;
  const [ids] = useState(() => ({ header: crypto.randomUUID(), line: crypto.randomUUID() }));
  const [created, setCreated] = useState<string>();
  const needsBuyer = !created && (props.mode === 'new' || !!header);
  const needsItem = props.mode !== 'header';
  const [buyers, setBuyers] = useState<{ search: string } & Cursor>({ search: '' });
  const [items, setItems] = useState<{ search: string } & Cursor>({ search: '' });
  const customers = useQuery(OrderBuyers, {
    skip: !needsBuyer,
    variables: buyers,
    fetchPolicy: 'no-cache',
  });
  const articles = useQuery(OrderArticles, {
    skip: !needsItem,
    variables: items,
    fetchPolicy: 'no-cache',
  });
  const [create] = useMutation(PlanningCreateCustomerOrder);
  const [add] = useMutation(PlanningCreateCustomerOrderLine);
  const [update] = useMutation(PlanningUpdateCustomerOrder);
  const [edit] = useMutation(PlanningUpdateCustomerOrderLine);
  const buyerPage = customers.data?.coreCustomers;
  const articlePage = articles.data?.coreArticles;
  const buyerChoices =
    buyerPage?.edges.map(({ node }) => ({
      value: node.id,
      label: `${node.name} (${node.code})`,
    })) ?? [];
  const itemChoices =
    articlePage?.edges.map(({ node }) => ({
      value: node.id,
      label: `${node.name} (${node.code}), ${unitOf(line?.articleId === node.id ? line.stockUnit : node.stockUnit).symbol}`,
    })) ?? [];
  const buyer = useChoice(
    buyerChoices,
    header && {
      value: header.customerId,
      label: header.customer
        ? `${header.customer.name} (${header.customer.code})`
        : 'Current customer',
    },
  );
  const item = useChoice(
    itemChoices,
    line && {
      value: line.articleId,
      label: `${line.article ? `${line.article.name} (${line.article.code})` : 'Current article'}, ${unitOf(line.stockUnit).symbol}`,
    },
  );
  const blocked = (needsBuyer && !buyer.value) || (needsItem && !item.value);
  async function submit(form: FormData) {
    const number = String(form.get('number') ?? '');
    const customerOwnNumber = String(form.get('reference') ?? '').trim();
    const fields = {
      number,
      customerId: form.get('buyer'),
      ...(customerOwnNumber && { customerOwnNumber }),
    };
    if (props.mode === 'header') {
      const parsed = updateCustomerOrder.input.safeParse({
        ...fields,
        id: props.header.id,
        expectedVersion: props.header.version,
      });
      if (!parsed.success)
        throw new RangeError(
          'Check the customer, reference and order number. Use up to 32 letters, digits, underscores or hyphens.',
        );
      await update({ variables: { input: parsed.data } });
      return props.saved(props.header.id);
    }
    const values = {
      articleId: form.get('item'),
      quantity: parseQuantity(String(form.get('quantity')).trim(), formats),
      expectedDeliveryDate: parsePlantDate(String(form.get('wanted')).trim(), formats),
    };
    if (props.mode === 'edit') {
      const input = updateCustomerOrderLine.input.safeParse({
        ...values,
        id: props.line.id,
        expectedVersion: props.line.version,
      });
      if (!input.success)
        throw new RangeError('Choose an article, a positive quantity and a valid date.');
      await edit({ variables: { input: input.data } });
      return props.saved(props.line.customerOrderId);
    }
    let customerOrderId = props.mode === 'add' ? props.orderId : (created ?? ids.header);
    const lineNumber = String(form.get('lineNumber'));
    if (!/^[1-9]\d{0,9}$/.test(lineNumber))
      throw new RangeError('Use a positive whole line number.');
    const first = createCustomerOrderLine.input.safeParse({
      ...values,
      customerOrderId,
      id: ids.line,
      lineNumber: Number(lineNumber),
    });
    if (!first.success)
      throw new RangeError('Check the line number, article, positive quantity and date.');
    if (needsBuyer) {
      const parsed = createCustomerOrder.input.safeParse({ ...fields, id: ids.header });
      if (!parsed.success)
        throw new RangeError(
          'Choose a customer and a unique order number of up to 32 letters, digits, underscores or hyphens.',
        );
      const { data } = await create({ variables: { input: parsed.data } });
      if (!data) throw new Error();
      customerOrderId = data.planningCreateCustomerOrder.id;
    }
    try {
      await add({ variables: { input: { ...first.data, customerOrderId } } });
    } catch (error) {
      if (needsBuyer) setCreated(customerOrderId);
      throw error;
    }
    await props.saved(customerOrderId);
  }
  const label = created
    ? 'Retry line'
    : props.mode === 'new'
      ? 'Create customer order'
      : header
        ? 'Save order'
        : 'Save line';
  return (
    <SaveForm
      label={label}
      recovery={
        created ? 'The header is saved. Open saved order or retry the first line.' : undefined
      }
      submit={submit}
      disabled={blocked}
      cancel={props.cancel}
      reload={props.reload}
    >
      {created && (
        <p>
          The header is saved.{' '}
          <Link
            className="text-link underline"
            to={
              planningLinks.customerOrders.customerOrder({ plant, customerOrderId: created }).href
            }
            search={source}
          >
            Open saved order
          </Link>{' '}
          or retry the first line.
        </p>
      )}
      {needsItem && (
        <FormSection
          title={
            line ? `Edit line ${line.lineNumber}` : props.mode === 'new' ? 'First line' : 'Add line'
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Find an article"
              value={items.search}
              maxLength={100}
              onChange={(e) => setItems({ search: e.target.value })}
            />
            {item.options.length > 0 && (
              <SelectField
                name="item"
                label="Article"
                placeholder="Choose an article"
                required
                {...item}
              />
            )}
            {articles.loading ? (
              <SearchStatus>Loading articles…</SearchStatus>
            ) : articles.error || !itemChoices.length ? (
              <div>
                <SearchStatus failed={!!articles.error}>
                  {articles.error
                    ? 'Could not load articles.'
                    : items.search
                      ? 'No matching articles.'
                      : 'No articles at this plant.'}
                </SearchStatus>
                {can('core.article:create') && (
                  <Link className="text-link underline" to={coreLinks.articles.new({ plant }).href}>
                    New article
                  </Link>
                )}{' '}
                <Button type="button" variant="outline" onClick={() => void articles.refetch()}>
                  Try again
                </Button>
              </div>
            ) : null}
            <OrderPager
              info={articlePage?.pageInfo}
              change={(c) => setItems({ search: items.search, ...c })}
            />
            <TextField
              name="quantity"
              label="Quantity"
              inputMode="decimal"
              required
              defaultValue={line ? formatNumber(line.quantity, formats) : ''}
              hint={`In stock units, for example ${formatNumber('12.5', formats)}.`}
            />
            <TextField
              name="wanted"
              label="Wanted date"
              required
              defaultValue={initialDate}
              hint={dateFormatHint(formats)}
            />
            {!line && (
              <TextField
                name="lineNumber"
                label="Line number"
                required
                inputMode="numeric"
                defaultValue={props.mode === 'new' ? '10' : ''}
              />
            )}
          </div>
          {!line && (
            <p className="text-sm text-muted-foreground">
              The line starts at the company. Assign a delivering plant after saving.
            </p>
          )}
        </FormSection>
      )}
      {needsBuyer && (
        <FormSection title="Customer and order">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Find a customer"
              value={buyers.search}
              maxLength={100}
              onChange={(e) => setBuyers({ search: e.target.value })}
            />
            {buyer.options.length > 0 && (
              <SelectField
                name="buyer"
                label="Customer"
                placeholder="Choose a customer"
                required
                {...buyer}
              />
            )}
            {customers.loading ? (
              <SearchStatus>Loading customers…</SearchStatus>
            ) : customers.error || !buyerChoices.length ? (
              <div>
                <SearchStatus failed={!!customers.error}>
                  {customers.error
                    ? 'Could not load customers.'
                    : buyers.search
                      ? 'No matching customers.'
                      : 'No customers yet.'}
                </SearchStatus>
                {companyCan('core.customer:create') && (
                  <Link
                    className="text-link underline"
                    to={coreLinks.customers.new({ plant }).href}
                  >
                    New customer
                  </Link>
                )}{' '}
                <Button type="button" variant="outline" onClick={() => void customers.refetch()}>
                  Try again
                </Button>
              </div>
            ) : null}
            <OrderPager
              info={buyerPage?.pageInfo}
              change={(c) => setBuyers({ search: buyers.search, ...c })}
            />
            <TextField
              name="number"
              label="Order number"
              maxLength={32}
              defaultValue={header?.number}
              required
            />
            <TextField
              name="reference"
              label="Customer reference"
              optional
              maxLength={64}
              defaultValue={header?.customerOwnNumber ?? ''}
            />
          </div>
        </FormSection>
      )}
    </SaveForm>
  );
}
