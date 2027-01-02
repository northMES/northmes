// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Archive, Hammer, Pencil, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { keepPlantSource } from '../../../../plant-source.ts';
import { ColumnsMenu } from '../../../../ui/components/columns-menu/index.ts';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { FilterChip } from '../../../../ui/components/filter-chip/index.ts';
import { FilterMenu } from '../../../../ui/components/filter-menu/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { readForbiddenState } from '../../no-access.tsx';
import { type ToolListSearch, toolListSearch, urlSearchOf } from '../../tool-list-search.ts';
import { canChangeTool } from '../../tool-states.tsx';
import type { ToolRow } from '../../tools.graphql.ts';
import { usePlaces } from '../../use-places.ts';
import { useTools } from '../../use-tools.ts';
import { useViewer, type Viewer } from '../../use-viewer.ts';

const searchFieldId = 'tools-search';
/** The id of the Show archived checkbox, which its label names. */
const showArchivedId = 'tools-show-archived';

const link = 'text-link underline underline-offset-2 hover:no-underline';

type Scope = 'company' | 'plant';

interface Names {
  readonly plant: string;
  readonly company: string;
}

function columnsOf(plant: string, names: Names, viewer: Viewer): DataTableColumn<ToolRow>[] {
  return [
    {
      id: 'code',
      header: 'Code',
      cell: (row) => (
        <Link
          to={coreLinks.tools.tool({ plant, toolId: row.id }).href}
          className={`font-mono ${link}`}
        >
          {row.code}
        </Link>
      ),
    },
    {
      id: 'name',
      header: 'Name',
      cell: (row) =>
        row.archivedAt === null ? (
          row.name
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            {row.name}
            <StatusBadge tone="neutral" icon={Archive}>
              Archived
            </StatusBadge>
          </span>
        ),
    },
    {
      id: 'scope',
      header: 'Scope',
      cell: (row) => (row.scope === 'company' ? names.company : names.plant),
    },
    {
      id: 'actions',
      header: 'Actions',
      headerHidden: true,
      cell: (row) =>
        row.archivedAt === null && canChangeTool(viewer, row, 'update') ? (
          <span className="flex justify-end">
            <Link
              to={coreLinks.tools.tool.edit({ plant, toolId: row.id }).href}
              aria-label={`Edit ${row.code}`}
              className={`${buttonVariants({ variant: 'outline' })} h-8 px-2.5`}
            >
              <Pencil aria-hidden />
              Edit
            </Link>
          </span>
        ) : null,
    },
  ];
}

const columnChoices = [
  { id: 'code', label: 'Code', alwaysShown: true },
  { id: 'name', label: 'Name' },
  { id: 'scope', label: 'Scope' },
] as const;

/** New tool, for a holder of core.tool:create at the plant or the company. */
function NewToolLink() {
  const { plant } = useShell();
  const viewer = useViewer();
  const permission = 'core.tool:create';
  if (!viewer.can(permission) && !viewer.canAtCompany(permission)) return null;
  return (
    <Link to={coreLinks.tools.new({ plant }).href} className={buttonVariants()}>
      <Plus aria-hidden />
      New tool
    </Link>
  );
}

export function ToolsScreen() {
  const { plant } = useShell();
  const view = toolListSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  const show = (next: ToolListSearch) =>
    navigate({ to: '.', search: keepPlantSource(urlSearchOf(next)), replace: true });
  const showArchived = view.archived === 1;
  // Preview bookmarks can request fields the register does not report.
  const unavailable = [view.source && 'Source', view.unused && 'Not used only'].filter(Boolean);
  const removeUnavailable = () => {
    const { source: _source, unused: _unused, ...rest } = view;
    show(rest);
    document.getElementById(searchFieldId)?.focus();
  };
  const setShowArchived = (shown: boolean) => {
    const { archived: _, ...rest } = view;
    show(shown ? { ...rest, archived: 1 } : rest);
  };
  const { data, previousData, error, refetch, pageError, retryPage } = useTools(showArchived);
  const places = usePlaces();
  const viewer = useViewer();
  const [hiddenColumns, setHiddenColumns] = useState<readonly string[]>([]);
  const names: Names = {
    plant: places.plant?.name ?? 'the plant',
    company: places.company?.name ?? 'The company',
  };

  // The rows of the list before stand in only while the next answer loads, never for a failed one.
  const failed = data === undefined && error !== undefined;
  const page = data?.coreTools ?? (failed ? undefined : previousData?.coreTools);
  const loaded = page !== undefined;
  const allRows = page?.edges.map(({ node }) => node) ?? [];
  const needle = view.q?.toLowerCase() ?? '';
  const matching = allRows.filter(
    (row) => row.code.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle),
  );
  const rows = matching.filter(
    (row) => view.scope === undefined || view.scope.includes(row.scope as Scope),
  );
  const columns = columnsOf(plant, names, viewer);
  const scopeLabel = (value: Scope) => (value === 'company' ? names.company : names.plant);
  const scopeOptions = (['company', 'plant'] as const).map((value) => ({
    value,
    label: scopeLabel(value),
    count: matching.filter((row) => row.scope === value).length,
  }));
  const withScope = (values: readonly string[]) => {
    const { scope: _scope, ...rest } = view;
    const scope = values.filter(
      (value): value is Scope => value === 'company' || value === 'plant',
    );
    show(scope.length === 0 ? rest : { ...rest, scope });
  };
  const clearFilters = () => {
    show(showArchived ? { archived: 1 } : {});
    document.getElementById(searchFieldId)?.focus();
  };

  const forbidden = data === undefined && isForbidden(error);
  const toolsText = `${rows.length} tool${rows.length === 1 ? '' : 's'}`;
  const statusLine = `${toolsText}. Sorted by code.`;
  const announced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!loaded) return;
    if (announced.current !== undefined && announced.current !== statusLine) announce(statusLine);
    announced.current = statusLine;
  }, [loaded, statusLine]);

  let state: PageState = { status: 'ready' };
  if (forbidden) {
    state = readForbiddenState('tools', names.plant);
  } else if (failed) {
    state = {
      status: 'error',
      title: 'Could not load tools',
      error,
      onRetry: () => refetch(),
    };
  } else if (pageError !== undefined) {
    state = {
      status: 'error',
      title: 'Could not load tools',
      error: pageError,
      onRetry: retryPage,
    };
  } else if (!loaded) {
    state = { status: 'loading' };
  } else if (allRows.length === 0) {
    state = {
      status: 'empty',
      icon: Hammer,
      title: 'No tools yet',
      description: 'Create a tool for this plant or share it across the company.',
      action: <NewToolLink />,
    };
  } else if (rows.length === 0) {
    state = {
      status: 'empty',
      title: 'No tools match these filters',
      description: 'Change or clear the filters to see tools again.',
      action: (
        <Button variant="link" onClick={clearFilters}>
          Clear filters
        </Button>
      ),
    };
  }
  return (
    <PageFrame
      title="Tools"
      actions={forbidden ? undefined : <NewToolLink />}
      toolbar={
        forbidden ? undefined : (
          <div className="flex flex-col gap-3">
            {unavailable.length > 0 && (
              <div role="note" className="flex flex-wrap items-center gap-2 text-sm">
                <span>
                  Filters not applied: {unavailable.join(', ')}. These filters are unavailable for
                  this register.
                </span>
                <Button variant="link" onClick={removeUnavailable}>
                  Remove unavailable filters
                </Button>
              </div>
            )}
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <SearchField
                  id={searchFieldId}
                  label="Search tools"
                  value={view.q ?? ''}
                  onSearch={(q) => {
                    const { q: _, ...rest } = view;
                    show(q.trim() === '' ? rest : { ...rest, q: q.trim() });
                  }}
                  className="w-full max-w-sm"
                />

                <FilterMenu
                  label="Scope"
                  heading="Show tools of these scopes"
                  options={scopeOptions}
                  selected={view.scope ?? []}
                  onChange={withScope}
                />
              </div>
              <Field orientation="horizontal" className="min-h-(--nm-target-min) w-auto">
                <Checkbox
                  id={showArchivedId}
                  checked={showArchived}
                  onCheckedChange={(shown) => setShowArchived(shown)}
                />
                <FieldLabel htmlFor={showArchivedId}>Show archived</FieldLabel>
              </Field>
            </div>
            {view.scope !== undefined && (
              <div className="flex flex-wrap items-center gap-2">
                <FilterChip
                  label="Scope"
                  values={view.scope.map((value) => ({
                    label: scopeLabel(value),
                    count: scopeOptions.find((each) => each.value === value)?.count ?? 0,
                  }))}
                  removeLabel="Remove the scope filter"
                  onRemove={() => withScope([])}
                />
                <Button variant="link" onClick={clearFilters}>
                  Clear filters
                </Button>
              </div>
            )}
            <p data-list-status className="text-xs text-muted-foreground">
              {failed ? '' : loaded ? statusLine : 'Loading tools.'}
            </p>
          </div>
        )
      }
      state={state}
      busy={data === undefined && page !== undefined}
    >
      <DataTable
        label={loaded ? `Tools of ${names.plant}` : 'Tools'}
        scrollLabel="Tools, scrolls sideways"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        hiddenColumns={hiddenColumns}
        headerMenu={
          <ColumnsMenu
            compact
            columns={columnChoices}
            hidden={hiddenColumns}
            onChange={setHiddenColumns}
          />
        }
        loading={!loaded}
        paging={{
          page: 1,
          pageSize: Math.max(25, rows.length),
          totalCount: rows.length,
          hasPreviousPage: false,
          hasNextPage: false,
          onPrevious: () => {},
          onNext: () => {},
        }}
      />
    </PageFrame>
  );
}
