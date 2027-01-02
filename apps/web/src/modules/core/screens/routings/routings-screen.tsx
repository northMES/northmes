// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useSearch } from '@tanstack/react-router';
import { Lock, Route } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { type RoutingPageSearch, routingPageSearch } from '../../routing-search.ts';
import { type Routing, type RoutingRow, RoutingsForbidden } from '../../routings-data.ts';
import { useRoutings } from '../../routings-source-context.ts';
import { useViewer } from '../../use-viewer.ts';

const link = 'text-link underline underline-offset-2 hover:no-underline';

function ArticleSetup() {
  const { plant } = useShell();
  const viewer = useViewer();
  const articles = useRef<HTMLAnchorElement>(null);
  const [retried, setRetried] = useState(false);
  const action = `inline-flex min-h-(--nm-target-min) items-center ${link}`;
  const status = viewer.loaded
    ? undefined
    : viewer.error
      ? 'Could not load permissions.'
      : 'Loading permissions…';
  useEffect(() => {
    if (status) announce(status);
  }, [status]);
  if (!viewer.loaded && !viewer.error && !retried) return <span>{status}</span>;
  return (
    <div className="flex flex-wrap justify-center gap-4">
      <p className="w-full">
        {status ??
          (viewer.canAtCompany('core.routing:manage')
            ? 'Open an active article assigned to this plant. In Routing, choose Add operation.'
            : 'Ask a company routing manager to add the first operation to an active article assigned to this plant.')}
      </p>
      {viewer.error !== undefined && (
        <Button
          variant="outline"
          onClick={() => {
            setRetried(true);
            articles.current?.focus();
            void viewer.retry().catch(() => undefined);
          }}
        >
          Try again
        </Button>
      )}
      <Link ref={articles} className={action} to={coreLinks.articles({ plant }).href}>
        Open articles
      </Link>
      {viewer.can('core.article:create') && (
        <Link className={action} to={coreLinks.articles.new({ plant }).href}>
          New article
        </Link>
      )}
    </div>
  );
}

type Row = Routing | RoutingRow;
function columnsOf(plant: string, preview: boolean, persisted: boolean): DataTableColumn<Row>[] {
  const columns: DataTableColumn<Row>[] = [
    {
      id: 'article',
      header: 'Article',
      cell: (routing) => (
        <span className="flex flex-col">
          <Link
            to={coreLinks.routings.routing({ plant, articleNumber: routing.articleNumber }).href}
            search={preview ? { preview: 'g1' } : undefined}
            className={`font-mono ${link}`}
          >
            {routing.articleNumber}
          </Link>
          <span className="text-xs text-muted-foreground">{routing.articleName}</span>
        </span>
      ),
    },
    {
      id: 'operations',
      header: 'Operations',
      numeric: true,
      cell: (routing) => (
        <span className="font-mono">
          {'operationCount' in routing ? routing.operationCount : routing.operations.length}
        </span>
      ),
    },
  ];
  if (persisted) return columns;
  columns.push(
    {
      id: 'version',
      header: 'ERP routing version',
      numeric: true,
      cell: (routing) => (
        <span className="font-mono">{'erpVersion' in routing && routing.erpVersion}</span>
      ),
    },
    {
      id: 'kept',
      header: 'Kept in NorthMES',
      cell: (routing) => {
        if (!('operations' in routing)) return null;
        const kept = routing.operations.filter((operation) => operation.kept !== undefined).length;
        return kept === 0 ? (
          <span className="text-xs text-muted-foreground">None</span>
        ) : (
          `${kept} operation${kept === 1 ? '' : 's'}`
        );
      },
    },
  );
  return columns;
}

export function RoutingsScreen() {
  const { plant } = useShell();
  const search = routingPageSearch(useSearch({ strict: false }));
  return <Register key={`${plant}:${search.preview ?? ''}`} plant={plant} {...search} />;
}

function Register({ plant, preview }: RoutingPageSearch & { plant: string }) {
  const [history, setHistory] = useState<string[]>([]);
  const { snapshot, error, retry } = useRoutings(preview, { after: history.at(-1) });
  const next = snapshot?.persisted ? snapshot.next : undefined;
  const rows = useMemo(
    () =>
      snapshot?.persisted
        ? [...snapshot.routings]
        : [...(snapshot?.routings ?? [])].sort((a, b) =>
            a.articleNumber < b.articleNumber ? -1 : a.articleNumber > b.articleNumber ? 1 : 0,
          ),
    [snapshot],
  );
  const columns = useMemo(
    () => columnsOf(plant, preview === 'g1', snapshot?.persisted === true),
    [plant, preview, snapshot?.persisted],
  );
  const page = history.length + 1;
  const lastPage = useRef(1);
  useEffect(() => {
    if (!snapshot || page === lastPage.current) return;
    lastPage.current = page;
    announce(`Page ${page}. ${rows.length} routing${rows.length === 1 ? '' : 's'}.`);
  }, [page, rows.length, snapshot]);
  let state: PageState = { status: 'ready' };
  if (snapshot === undefined && error instanceof RoutingsForbidden) {
    state = {
      status: 'empty',
      icon: Lock,
      title: 'You need the permission to read routings at this plant',
      description: 'Ask your plant admin for permission to read articles and routings.',
    };
  } else if (snapshot === undefined && error !== undefined) {
    state = { status: 'error', title: 'Could not load routings', error, onRetry: retry };
  } else if (snapshot === undefined) {
    state = { status: 'loading' };
  } else if (rows.length === 0 && history.length === 0) {
    state = {
      status: 'empty',
      icon: Route,
      title: 'No routings yet',
      description: 'No active article assigned to this plant has a routing.',
      action: snapshot.persisted ? <ArticleSetup /> : undefined,
    };
  }
  return (
    <PageFrame
      title="Routings"
      toolbar={
        <p className="text-xs text-muted-foreground" data-list-status>
          {error !== undefined
            ? null
            : snapshot === undefined
              ? 'Loading routings.'
              : `${rows.length} routing${rows.length === 1 ? '' : 's'} on this page. Sorted by article number.${
                  !snapshot.persisted && snapshot.fixture
                    ? ` Showing fixture ${snapshot.fixture}.`
                    : ''
                }`}
        </p>
      }
      state={state}
    >
      <DataTable
        label="Routings"
        columns={columns}
        rows={rows}
        getRowId={(routing) => routing.articleNumber}
        loading={snapshot === undefined}
      />
      {(history.length > 0 || next) && (
        <nav aria-label="Routing pages" className="flex gap-2">
          <Button disabled={!history.length} onClick={() => setHistory(history.slice(0, -1))}>
            Previous page
          </Button>
          <Button
            disabled={!next}
            onClick={() => {
              if (next) setHistory([...history, next]);
            }}
          >
            Next page
          </Button>
        </nav>
      )}
    </PageFrame>
  );
}
