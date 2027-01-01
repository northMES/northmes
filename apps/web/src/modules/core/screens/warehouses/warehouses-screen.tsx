// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Plus, Warehouse as WarehouseIcon } from 'lucide-react';
import { useState } from 'react';
import { keepPlantSource } from '../../../../plant-source.ts';
import { ColumnsMenu } from '../../../../ui/components/columns-menu/index.ts';
import { ConfirmDialog } from '../../../../ui/components/confirm-dialog/index.ts';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { noAccessState } from '../../no-access.tsx';
import { useCompanyId, usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import { warehouseListSearch } from '../../warehouse-list-search.ts';
import { CoreArchiveWarehouse } from './archive-warehouse.graphql.ts';
import { CoreRestoreWarehouse } from './restore-warehouse.graphql.ts';
import { type Warehouse, WarehouseForm } from './warehouse-form.tsx';
import { CoreWarehouses } from './warehouses.graphql.ts';

const choices = [
  { id: 'code', label: 'Code', alwaysShown: true },
  { id: 'name', label: 'Name' },
  { id: 'plant', label: 'Plant' },
];

export function WarehousesScreen() {
  const companyId = useCompanyId() ?? '';
  return <CompanyWarehouses key={companyId} companyId={companyId} />;
}

function CompanyWarehouses({ companyId }: { companyId: string }) {
  const viewer = useViewer();
  const places = usePlaces();
  const canRead = viewer.canAtCompany('core.warehouse:read');
  const navigate = useNavigate();
  const {
    q,
    plant,
    archived,
    after,
    before,
    page = 1,
  } = warehouseListSearch(useSearch({ strict: false }));
  const filters = { q, plant, archived };
  const show = (search: Record<string, unknown>) =>
    navigate({ to: '.', search: keepPlantSource(search), replace: true });
  const [hidden, setHidden] = useState<readonly string[]>([]);
  // Keep the row as opened, including its version, until the editor closes.
  const [editing, edit] = useState<Warehouse | null>();
  const [target, confirm] = useState<Warehouse>();
  const [archive] = useMutation(CoreArchiveWarehouse);
  const [restore] = useMutation(CoreRestoreWarehouse);
  const selected = places.plants.find((p) => p.slug === plant);
  const list = useQuery(CoreWarehouses, {
    skip: !canRead || !companyId || !places.company,
    fetchPolicy: 'no-cache',
    variables: {
      companyId,
      search: q,
      plantId: selected?.id,
      includeArchived: archived === 1,
      after,
      before,
    },
  });
  const result = list.data?.coreWarehouses;
  const info = result?.pageInfo;
  const rows = result?.edges.map((edge) => edge.node) ?? [];
  const error = viewer.error ?? places.error ?? list.error;
  const denied = (viewer.loaded && !canRead) || isForbidden(error);
  const retry = () =>
    viewer.error ? viewer.retry() : places.error ? places.retry() : list.refetch();
  const refresh = () => {
    void list.refetch().catch(() => {});
  };
  const canEdit = viewer.canAtCompany('core.warehouse:update');
  const canArchive = viewer.canAtCompany('core.warehouse:archive');
  const columns: DataTableColumn<Warehouse>[] = [
    {
      id: 'code',
      header: 'Code',
      cell: (row) => (
        <span className="font-mono">
          {row.code}
          {row.archivedAt ? ' (archived)' : ''}
        </span>
      ),
    },
    { id: 'name', header: 'Name', cell: (row) => row.name },
    {
      id: 'plant',
      header: 'Plant',
      cell: (row) => places.plants.find((p) => p.id === row.plantId)?.name ?? 'Unavailable',
    },
  ];
  if (canEdit || canArchive)
    columns.push({
      id: 'actions',
      header: 'Actions',
      headerHidden: true,
      cell: (row) => {
        const action = row.archivedAt ? 'Restore' : 'Archive';
        return (
          <span className="flex justify-end gap-2">
            {canEdit && !row.archivedAt && (
              <Button
                variant="outline"
                disabled={list.loading}
                aria-label={`Edit, ${row.code}`}
                onClick={() => edit(row)}
              >
                Edit
              </Button>
            )}
            {canArchive && (
              <Button
                variant="outline"
                disabled={list.loading}
                aria-label={`${action}, ${row.code}`}
                onClick={() => confirm(row)}
              >
                {action}
              </Button>
            )}
          </span>
        );
      },
    });
  let state: PageState = { status: 'ready' };
  if (denied)
    state = noAccessState(
      'Warehouses',
      'core.warehouse:read',
      places.company?.name ?? 'this company',
      'a company admin',
    );
  else if (error)
    state = { status: 'error', title: 'Could not load warehouses', error, onRetry: retry };
  else if (!result) state = { status: 'loading' };
  else if (!rows.length)
    state =
      q || plant || after || before
        ? {
            status: 'empty',
            title: 'No warehouses match these filters',
            description: 'Return to the first page of all active warehouses.',
            action: (
              <Button variant="link" onClick={() => show({})}>
                Clear filters
              </Button>
            ),
          }
        : {
            status: 'empty',
            icon: WarehouseIcon,
            title: 'No warehouses yet',
            description: 'Each warehouse belongs to this company and serves one plant.',
          };
  const ready = !denied && !error && !!result;
  return (
    <>
      <PageFrame
        title={denied ? 'No access to Warehouses' : 'Warehouses'}
        state={state}
        actions={
          ready && viewer.canAtCompany('core.warehouse:create') ? (
            <Button onClick={() => edit(null)}>
              <Plus aria-hidden />
              New warehouse
            </Button>
          ) : undefined
        }
        toolbar={
          denied ? undefined : (
            <div className="flex flex-wrap items-center gap-3">
              <SearchField
                label="Search warehouses"
                value={q ?? ''}
                onSearch={(value) => show({ ...filters, q: value.trim() || undefined })}
              />
              <Field orientation="horizontal" className="w-auto">
                <FieldLabel htmlFor="warehouse-plant-filter">Filter by plant</FieldLabel>
                <NativeSelect
                  id="warehouse-plant-filter"
                  value={selected?.slug ?? ''}
                  onChange={(event) => show({ ...filters, plant: event.target.value || undefined })}
                >
                  <NativeSelectOption value="">All plants</NativeSelectOption>
                  {places.plants.map((p) => (
                    <NativeSelectOption key={p.id} value={p.slug}>
                      {p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="show-archived"
                  checked={archived === 1}
                  onCheckedChange={(checked) =>
                    show({ ...filters, archived: checked ? 1 : undefined })
                  }
                />
                <FieldLabel htmlFor="show-archived">Show archived</FieldLabel>
              </Field>
            </div>
          )
        }
      >
        <DataTable
          label="Warehouses"
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          loading={!result}
          hiddenColumns={hidden}
          headerMenu={
            <ColumnsMenu compact columns={choices} hidden={hidden} onChange={setHidden} />
          }
          paging={{
            page,
            pageSize: 25,
            totalCount: result?.totalCount ?? 0,
            hasNextPage: !!info?.hasNextPage,
            hasPreviousPage: !!info?.hasPreviousPage,
            onNext: () => show({ ...filters, after: info?.endCursor, page: page + 1 }),
            onPrevious: () =>
              show(page <= 2 ? filters : { ...filters, before: info?.startCursor, page: page - 1 }),
          }}
        />
      </PageFrame>
      {!denied && editing !== undefined && (
        <WarehouseForm
          companyId={companyId}
          row={editing}
          plants={places.plants}
          close={() => edit(undefined)}
          refresh={refresh}
        />
      )}
      {!denied && target && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) confirm(undefined);
          }}
          title={`${target.archivedAt ? 'Restore' : 'Archive'} warehouse ${target.code}?`}
          description={
            target.archivedAt
              ? 'The warehouse will appear in the active list.'
              : 'The warehouse will leave the active list and keep its code.'
          }
          confirmLabel={target.archivedAt ? 'Restore warehouse' : 'Archive warehouse'}
          destructive={!target.archivedAt}
          focusAfterConfirm={() => document.querySelector<HTMLElement>('h1')}
          onConfirm={async () => {
            const change = target.archivedAt ? restore : archive;
            try {
              await change({
                variables: { input: { id: target.id, expectedVersion: target.version } },
              });
            } catch (error) {
              if (hasErrorCode(error, 'core.version_conflict')) {
                refresh();
                throw new Error('This warehouse changed. Cancel and review the latest version.');
              }
              throw error;
            }
            announce(`Warehouse ${target.code} ${target.archivedAt ? 'restored' : 'archived'}`);
            refresh();
          }}
        />
      )}
    </>
  );
}
