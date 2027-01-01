// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import { formatQuantity } from '@northmes/contracts/format';
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { usePlantTime, useShell } from '@northmes/web-sdk';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useEffect, useRef } from 'react';
import { z } from 'zod';
import { DataTable } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { PlanningManualStock } from './manual-stock.graphql.ts';
import { type Cursor, StockPages } from './stock-pages.tsx';

const cursor = z.string().max(4096).optional().catch(undefined);
const view = z.object({
  q: z.union([z.number(), z.string()]).transform(String).pipe(z.string().trim().max(100)).catch(''),
  after: cursor,
  before: cursor,
});

export type ArticlePageFocus = Cursor & { warehouseId: string; q: string };

export function StockArticles({
  pageFocus,
  warehouseId,
  toolbar,
  preview,
  canCreate,
}: {
  warehouseId: string;
  pageFocus: React.RefObject<ArticlePageFocus | null>;
  toolbar: ReactNode;
  preview: ReactNode;
  canCreate: boolean;
}) {
  const { plant } = useShell();
  const formats = usePresentation();
  const time = usePlantTime();
  const navigate = useNavigate();
  const { search: locationSearch } = useLocation();
  const { q, after, before } = view.parse(locationSearch);
  const show = (next: Cursor, search = q) =>
    void navigate({
      to: '.',
      search: {
        warehouseId: next.after || next.before ? warehouseId : locationSearch.warehouseId,
        q: search || undefined,
        ...next,
      },
    });
  const { data, error, refetch } = useQuery(PlanningManualStock, {
    variables: { warehouseId, search: q, after: after ?? null, before: before ?? null },
    fetchPolicy: 'no-cache',
  });
  const page = data?.planningManualStock;
  const pager = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!page && !error) return;
    const target = pageFocus.current;
    pageFocus.current = null;
    if (
      !target ||
      target.warehouseId !== warehouseId ||
      target.q !== q ||
      target.after !== after ||
      target.before !== before ||
      document.activeElement !== document.body
    )
      return;
    const buttons = pager.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
    const button = after ? buttons?.[buttons.length - 1] : buttons?.[0];
    requestAnimationFrame(() => {
      if (button?.isConnected && document.activeElement === document.body) button.focus();
    });
  }, [pageFocus, warehouseId, q, after, before, page, error]);
  let state: PageState = { status: 'ready' };
  const reset = (
    <Button variant="outline" onClick={() => show({}, '')}>
      Show all articles
    </Button>
  );
  if (error)
    state = {
      status: 'error',
      title: 'Could not load stock',
      error,
      onRetry: () => refetch(),
      action: reset,
    };
  else if (!page) state = { status: 'loading' };
  else if (!page.edges.length)
    state =
      after || before
        ? {
            status: 'empty',
            title: 'No articles on this page',
            description: 'The list has changed.',
            action: reset,
          }
        : q
          ? {
              status: 'empty',
              title: 'No matching articles',
              description: 'Try a different number or name.',
              action: reset,
            }
          : {
              status: 'empty',
              title: 'No articles at this plant',
              description: 'Create an article or assign an active article to this plant.',
              action: (
                <Link
                  className={buttonVariants()}
                  to={
                    canCreate
                      ? coreLinks.articles.new({ plant }).href
                      : coreLinks.articles({ plant }).href
                  }
                >
                  {canCreate ? 'New article' : 'View articles'}
                </Link>
              ),
            };
  return (
    <PageFrame
      title="Stock"
      actions={preview}
      meta="Manual warehouse counts"
      state={state}
      toolbar={
        <div className="flex flex-wrap items-end gap-4">
          {toolbar}
          <SearchField
            id="stock-articles"
            label="Search articles"
            value={q}
            onSearch={(text) => show({}, text.trim())}
            className="w-full max-w-sm"
          />
        </div>
      }
    >
      {page ? (
        <div className="grid min-w-0 gap-3">
          <DataTable
            label="Stock by article"
            scrollLabel="Stock by article, scrolls sideways"
            rows={page.edges.map((e) => e.node)}
            getRowId={(row) => row.articleId}
            columns={[
              {
                id: 'article',
                header: 'Article',
                cell: (row) => (
                  <Link
                    className="inline-grid text-link underline-offset-2 hover:underline"
                    to={planningLinks.stock.article({ plant, articleId: row.articleId }).href}
                    search={{ warehouseId, q: q || undefined, after, before }}
                  >
                    <span className="font-mono font-semibold">{row.articleCode}</span>
                    <span className="text-foreground">{row.articleName}</span>
                  </Link>
                ),
              },
              { id: 'unit', header: 'Stock unit', cell: (row) => unitOf(row.stockUnit).symbol },
              {
                id: 'quantity',
                header: 'Last count',
                numeric: true,
                cell: (row) =>
                  row.quantity === null ? (
                    <span className="text-muted-foreground">
                      {row.version ? 'Recount needed' : 'Unknown'}
                    </span>
                  ) : (
                    formatQuantity(row.quantity, row.stockUnit, formats)
                  ),
              },
              {
                id: 'time',
                header: 'Counted at',
                cell: (row) =>
                  row.countedAt ? (
                    <time dateTime={row.countedAt}>{time.formatDateTime(row.countedAt)}</time>
                  ) : (
                    'No count in this unit'
                  ),
              },
            ]}
          />
          <div ref={pager}>
            <StockPages
              connection={page}
              label="Articles"
              show={(next) => {
                pageFocus.current = { warehouseId, q, ...next };
                show(next);
              }}
            />
          </div>
        </div>
      ) : (
        'Loading stock…'
      )}
    </PageFrame>
  );
}
