// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { shownListPage } from '../../../../ui/lib/shown-list-page.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import {
  type CustomerListSearch,
  customerListSearch,
  customerViewSearch,
  sortedBy,
  sortOf,
  urlSearchOf,
} from '../../customer-list-search.ts';
import { useCustomerPreview } from '../../customers-source-context.ts';
import { readForbiddenState } from '../../no-access.tsx';
import { useViewer } from '../../use-viewer.ts';
import { CoreCustomers, type CoreCustomersQuery } from './customers.graphql.ts';
import { CustomersPreview } from './customers-preview.tsx';

const pageSize = 25;
type Row = CoreCustomersQuery['coreCustomers']['edges'][number]['node'];
function CustomerList() {
  const { plant } = useShell();
  const viewer = useViewer();
  const navigate = useNavigate();
  const view = customerListSearch(useSearch({ strict: false }));
  const show = (next: CustomerListSearch) =>
    navigate({ to: '.', search: customerViewSearch(next), replace: true });
  const { page = 1, after, before, ...filters } = view;
  const requested = sortOf(view);
  const sort =
    requested.id === 'code' || requested.id === 'name' ? requested : { id: 'name', desc: false };
  const { data, previousData, loading, error, refetch } = useQuery(CoreCustomers, {
    fetchPolicy: 'network-only',
    variables: {
      ...(before ? { before, last: pageSize } : { first: pageSize, after }),
      search: view.q,
      includeArchived: view.archived === 1,
      orderBy: [
        { field: sort.id === 'code' ? 'CODE' : 'NAME', direction: sort.desc ? 'DESC' : 'ASC' },
      ],
    },
  });
  const result = data?.coreCustomers;
  const shown = shownListPage({
    page: result,
    previous: previousData?.coreCustomers,
    failed: !!error,
    searching: !!view.q,
  });
  const count = result?.totalCount;
  const settled = !loading && viewer.loaded && !viewer.error && !error && count !== undefined;
  const last = useRef<string | undefined>(undefined);
  const status = `${count} customer${count === 1 ? '' : 's'}. Page ${page}. Sorted by ${sort.id === 'code' ? 'customer number' : 'name'} ${sort.desc ? 'descending' : 'ascending'}.`;
  const key = JSON.stringify([status, view.q, view.archived]);
  useEffect(() => {
    if (!settled) return;
    if (last.current !== undefined && last.current !== key) announce(status);
    last.current = key;
  }, [settled, key, status]);
  const info = result?.pageInfo;
  const columns: DataTableColumn<Row>[] = [
    {
      id: 'code',
      header: 'Customer number',
      sortable: true,
      cell: (row) => (
        <Link
          className="font-mono text-link underline"
          to={coreLinks.customers.customer({ plant, customerId: row.id }).href}
        >
          {row.code}
        </Link>
      ),
    },
    {
      id: 'name',
      header: 'Name',
      sortable: true,
      cell: (row) => (
        <span className="inline-flex items-center gap-2">
          {row.name}
          {row.archivedAt !== null && <StatusBadge tone="neutral">Archived</StatusBadge>}
        </span>
      ),
    },
  ];
  let state: PageState = { status: 'ready' };
  if (isForbidden(error)) state = readForbiddenState('customers', 'this company');
  else if (
    hasErrorCode(error, 'core.list.invalid_cursor') ||
    (result?.edges.length === 0 && (before || after))
  )
    state = {
      status: 'empty',
      title: 'This page has changed',
      description: 'Return to the first page to see the current list.',
      action: <Button onClick={() => show(filters)}>First page</Button>,
    };
  else if (error || viewer.error)
    state = {
      status: 'error',
      title: 'Could not load customers',
      error: error ?? viewer.error,
      onRetry: () => Promise.all([refetch(), viewer.retry()]),
    };
  else if (!shown || !viewer.loaded) state = { status: 'loading' };
  else if (shown.edges.length === 0)
    state = view.q
      ? {
          status: 'empty',
          title: 'No matching customers',
          description: 'Search by customer number or name.',
          action: <Button onClick={() => show({})}>Clear filters</Button>,
        }
      : {
          status: 'empty',
          title: 'No customers yet',
          description: 'Customers are shared by every plant in the company.',
        };
  return (
    <PageFrame
      title="Customers"
      state={state}
      actions={
        !isForbidden(error) && viewer.canAtCompany('core.customer:create') ? (
          <Link className={buttonVariants()} to={coreLinks.customers.new({ plant }).href}>
            New customer
          </Link>
        ) : undefined
      }
      toolbar={
        isForbidden(error) ? undefined : (
          <div className="flex flex-wrap items-center gap-4">
            <SearchField
              id="customers-search"
              label="Search customers"
              value={view.q ?? ''}
              onSearch={(text) =>
                navigate({
                  to: '.',
                  replace: true,
                  search: (current: Record<string, unknown>) => {
                    const {
                      q: _q,
                      page: _page,
                      after: _after,
                      before: _before,
                      ...rest
                    } = customerListSearch(current);
                    return urlSearchOf(text.trim() ? { ...rest, q: text.trim() } : rest, current);
                  },
                })
              }
            />
            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id="customers-archived"
                checked={view.archived === 1}
                onCheckedChange={(checked) => {
                  const { archived: _, ...rest } = filters;
                  show(checked ? { ...rest, archived: 1 } : rest);
                }}
              />
              <FieldLabel htmlFor="customers-archived">Show archived</FieldLabel>
            </Field>
          </div>
        )
      }
    >
      <DataTable
        label="Customers"
        columns={columns}
        rows={shown?.edges.map(({ node }) => node) ?? []}
        getRowId={(row) => row.id}
        loading={!shown || !viewer.loaded}
        stale={!result && !!shown}
        sort={sort}
        onSortChange={(next) => show(sortedBy(filters, next))}
        paging={{
          page,
          pageSize,
          totalCount: result?.totalCount,
          hasPreviousPage: page > 1 && !!info?.hasPreviousPage,
          hasNextPage: !!info?.hasNextPage,
          onNext: () => {
            if (info?.endCursor) show({ ...filters, page: page + 1, after: info.endCursor });
          },
          onPrevious: () => {
            if (page === 2) show(filters);
            else if (info?.startCursor)
              show({ ...filters, page: page - 1, before: info.startCursor });
          },
        }}
      />
    </PageFrame>
  );
}
export function CustomersScreen() {
  return useCustomerPreview() ? <CustomersPreview /> : <CustomerList />;
}
