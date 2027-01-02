// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { formatQuantity } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { usePlantTime } from '@northmes/web-sdk';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { keepPlantSource } from '../../../../plant-source.ts';
import { DataTable } from '../../../../ui/components/data-table/index.ts';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { OrderArticle } from '../../components/order-article/index.ts';
import { type Cursor, OrderPager } from '../../components/order-pager/index.ts';
import { PlanningCustomerOrderLines } from '../../customer-lines.graphql.ts';
import { PlanningCustomerOrders } from '../../customer-orders.graphql.ts';
import { useCustomerAccess } from '../../use-customer-access.ts';

export function PlantCustomerOrders() {
  const { plant, createHeader, buyers, articles, source } = useCustomerAccess();
  const formats = usePresentation();
  const time = usePlantTime();
  const navigate = useNavigate();
  const { search: raw } = useLocation();
  const q =
    typeof raw.q === 'string' || typeof raw.q === 'number' ? String(raw.q).slice(0, 100) : '';
  const lines = raw.view === 'lines' || raw.view === 'outstanding';
  const customerId = z.uuid().optional().catch(undefined).parse(raw.customer);
  const after = typeof raw.after === 'string' ? raw.after : undefined;
  const before = !after && typeof raw.before === 'string' ? raw.before : undefined;
  const variables = { search: q, customerId, after, before, buyers };
  const orders = useQuery(PlanningCustomerOrders, {
    variables,
    skip: lines,
    fetchPolicy: 'no-cache',
  });
  const items = useQuery(PlanningCustomerOrderLines, {
    variables: { ...variables, articles, outstanding: raw.view === 'outstanding' },
    skip: !lines,
    fetchPolicy: 'no-cache',
  });
  const result = lines ? items : orders;
  const headers = orders.data?.planningCustomerOrders;
  const rows = items.data?.planningCustomerOrderLines;
  const page = lines ? rows : headers;
  const show = (
    view: unknown,
    search: string,
    cursor: Cursor = {},
    customer: string | undefined = customerId,
  ) =>
    void navigate({
      to: '.',
      replace: true,
      search: keepPlantSource({ ...source, view, q: search || undefined, customer, ...cursor }),
    });
  const link = (id: string, label: string) => (
    <Link
      className="font-mono text-link underline"
      to={planningLinks.customerOrders.customerOrder({ plant, customerOrderId: id }).href}
      search={source}
    >
      {label}
    </Link>
  );
  return (
    <PageFrame
      title="Customer orders"
      actions={
        createHeader ? (
          <Link
            className={buttonVariants()}
            to={planningLinks.customerOrders.new({ plant }).href}
            search={source}
          >
            New customer order
          </Link>
        ) : undefined
      }
      state={
        result.error
          ? {
              status: 'error',
              title: 'Could not load customer orders',
              error: result.error,
              onRetry: () => result.refetch(),
            }
          : { status: result.loading ? 'loading' : 'ready' }
      }
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            label="Search order number or reference"
            value={q}
            onSearch={(value) => show(raw.view, value)}
          />
          {(['orders', 'lines', 'outstanding'] as const).map((view) => (
            <Button
              key={view}
              variant="outline"
              aria-pressed={view === (raw.view ?? 'orders')}
              onClick={() => show(view, q)}
            >
              {view === 'orders'
                ? 'All orders'
                : view === 'lines'
                  ? 'Order lines'
                  : 'Outstanding lines'}
            </Button>
          ))}
          {customerId && (
            <Button
              variant="outline"
              onClick={() => void navigate({ to: '.', search: keepPlantSource(source) })}
            >
              Clear customer filter
            </Button>
          )}
        </div>
        {result.loading ? (
          <p>Loading customer orders…</p>
        ) : !page?.edges.length ? (
          <div>
            <h2 className="font-semibold">
              {q || customerId
                ? 'No matching orders'
                : lines
                  ? 'No matching lines'
                  : 'No customer orders yet'}
            </h2>
            <p>
              {q || customerId
                ? 'Change the search or clear the filter.'
                : lines
                  ? 'Only company lines and lines for this plant are visible.'
                  : 'Orders saved by your company will appear here.'}
            </p>
            <Button variant="outline" onClick={() => void result.refetch()}>
              Try again
            </Button>
          </div>
        ) : lines && rows ? (
          <DataTable
            label="Order lines"
            scrollLabel="Order lines, scrolls sideways"
            rows={rows.edges.map((e) => e.node)}
            getRowId={(r) => r.id}
            columns={[
              {
                id: 'article',
                header: 'Article',
                cell: (r) => <OrderArticle article={r.article ?? null} />,
              },
              {
                id: 'order',
                header: 'Order and line',
                cell: (r) =>
                  link(
                    r.customerOrderId,
                    `${r.customerOrder?.number ?? 'Order'} / ${r.lineNumber}`,
                  ),
              },
              {
                id: 'customer',
                header: 'Customer',
                cell: (r) => r.customerOrder?.customer?.name ?? 'Unavailable',
              },
              {
                id: 'quantity',
                header: 'Ordered',
                numeric: true,
                cell: (r) => formatQuantity(r.quantity, r.stockUnit, formats),
              },
              {
                id: 'allocated',
                header: 'Allocated',
                numeric: true,
                cell: (r) => formatQuantity(r.allocatedQuantity, r.stockUnit, formats),
              },
              {
                id: 'date',
                header: 'Wanted date',
                cell: (r) => time.formatDate(r.expectedDeliveryDate),
              },
            ]}
          />
        ) : (
          headers && (
            <DataTable
              label="Customer orders"
              scrollLabel="Customer orders, scrolls sideways"
              rows={headers.edges.map((e) => e.node)}
              getRowId={(r) => r.id}
              columns={[
                { id: 'number', header: 'Order', cell: (r) => link(r.id, r.number) },
                {
                  id: 'customer',
                  header: 'Customer',
                  cell: (r) =>
                    r.customer ? `${r.customer.name} (${r.customer.code})` : 'Unavailable',
                },
                {
                  id: 'reference',
                  header: 'Customer reference',
                  cell: (r) => r.customerOwnNumber ?? 'None',
                },
              ]}
            />
          )
        )}
        <OrderPager info={page?.pageInfo} change={(cursor) => show(raw.view, q, cursor)} />
      </div>
    </PageFrame>
  );
}
