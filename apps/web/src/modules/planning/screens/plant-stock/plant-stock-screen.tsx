// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useLocation, useNavigate, useParams } from '@tanstack/react-router';
import { useContext, useRef, useState } from 'react';
import { z } from 'zod';
import { ExamplePlant } from '../../../../example-plant.ts';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { StockAccess, type StockAccessQuery } from './stock-access.graphql.ts';
import { type ArticlePageFocus, StockArticles } from './stock-articles.tsx';
import { StockDetail } from './stock-detail.tsx';
import { StockWarehouses } from './stock-warehouses.graphql.ts';

type Viewer = StockAccessQuery['coreViewer'];
const selection = z.object({ warehouseId: z.uuid().optional(), articleId: z.uuid().optional() });
export function PlantStockScreen() {
  // The first page change adds the default warehouse to the URL and remounts WarehouseStock.
  const pageFocus = useRef<ArticlePageFocus | null>(null);
  const warehouseFocus = useRef<string | null>(null);
  const { plant } = useShell();
  const examples = useContext(ExamplePlant);
  const { search } = useLocation();
  const { articleId } = useParams({ strict: false });
  const access = useQuery(StockAccess, { fetchPolicy: 'no-cache' });
  const viewer = access.data?.coreViewer;
  const href = planningLinks.stock({ plant }).href;
  if (access.error)
    return (
      <PageFrame
        title="Stock"
        state={{
          status: 'error',
          title: 'Could not check stock access',
          error: access.error,
          onRetry: () => access.refetch(),
        }}
      >
        {null}
      </PageFrame>
    );
  if (!viewer)
    return (
      <PageFrame title="Stock" state={{ status: 'loading' }}>
        Checking stock access…
      </PageFrame>
    );
  if (
    !['planning.stock:read', 'core.article:read', 'core.warehouse:read'].every((key) =>
      viewer.plantPermissions.includes(key),
    )
  )
    return (
      <PageFrame
        title="No access to Stock"
        state={{
          status: 'empty',
          description:
            'Ask your administrator for stock, article and warehouse read access at this plant.',
        }}
      >
        {null}
      </PageFrame>
    );
  const selected = selection.safeParse({ articleId, warehouseId: search.warehouseId });
  if (!selected.success)
    return (
      <PageFrame
        title="Stock"
        state={{
          status: 'empty',
          title: 'Invalid stock link',
          description: 'Choose an article and warehouse from Stock.',
          action: (
            <Link to={href} search={{}} className="text-link underline">
              Back to Stock
            </Link>
          ),
        }}
      >
        {null}
      </PageFrame>
    );
  return (
    <WarehouseStock
      key={selected.data.warehouseId}
      pageFocus={pageFocus}
      warehouseFocus={warehouseFocus}
      viewer={viewer}
      {...selected.data}
      preview={
        examples && !articleId ? (
          <Link to={href} search={{ preview: 'g1' }} className="text-link underline">
            View demo stock
          </Link>
        ) : null
      }
    />
  );
}

function WarehouseStock({
  pageFocus,
  warehouseFocus,
  viewer,
  warehouseId,
  articleId,
  preview,
}: {
  viewer: Viewer;
  pageFocus: React.RefObject<ArticlePageFocus | null>;
  warehouseFocus: React.RefObject<string | null>;
  warehouseId?: string | undefined;
  articleId?: string | undefined;
  preview: React.ReactNode;
}) {
  const { plant } = useShell();
  const navigate = useNavigate();
  const [moreError, setMoreError] = useState(false);
  const { data, error, loading, refetch, fetchMore } = useQuery(StockWarehouses, {
    variables: { id: warehouseId ?? '', lookup: !!warehouseId },
    fetchPolicy: 'no-cache',
  });
  if (error)
    return (
      <PageFrame
        title="Stock"
        state={{
          status: 'error',
          title: 'Could not load warehouses',
          error,
          onRetry: () => refetch(),
        }}
      >
        {null}
      </PageFrame>
    );
  if (!data)
    return (
      <PageFrame title="Stock" state={{ status: 'loading' }}>
        Loading warehouses…
      </PageFrame>
    );
  const { edges, pageInfo } = data.coreWarehouses;
  const options = edges.map(({ node }) => node);
  const active = warehouseId ? data.coreWarehouse : options[0];
  if (!options.length)
    return (
      <PageFrame
        title="Stock"
        actions={preview}
        state={{
          status: 'empty',
          title: 'No warehouses at this plant',
          description: 'Map an active warehouse to this plant before recording stock.',
          action: viewer.companyPermissions.includes('core.warehouse:read') ? (
            <Link className={buttonVariants()} to={coreLinks.settings.warehouses({ plant }).href}>
              Manage warehouses
            </Link>
          ) : null,
        }}
      >
        {null}
      </PageFrame>
    );
  if (!active || ('archivedAt' in active && active.archivedAt))
    return (
      <PageFrame
        title="Stock"
        state={{
          status: 'empty',
          title: 'Warehouse unavailable',
          description: 'This warehouse is no longer active at this plant.',
          action: (
            <Link
              to={planningLinks.stock({ plant }).href}
              search={{}}
              className="text-link underline"
            >
              Choose another warehouse
            </Link>
          ),
        }}
      >
        {null}
      </PageFrame>
    );
  if (!options.some((w) => w.id === active.id)) options.unshift(active);
  const toolbar = (
    <div className="flex min-w-0 max-w-full flex-wrap items-end gap-3">
      <SelectField
        className="w-72 max-w-full"
        label="Warehouse"
        ref={(select) => {
          if (!select || warehouseFocus.current !== active.id) return;
          warehouseFocus.current = null;
          if (document.activeElement === document.body) select.focus();
        }}
        value={active.id}
        options={options.map((w) => ({ label: `${w.code}, ${w.name}`, value: w.id }))}
        onChange={(event) => {
          warehouseFocus.current = event.target.value;
          void navigate({ to: '.', search: { warehouseId: event.target.value } });
        }}
      />
      {pageInfo.hasNextPage && (
        <Button
          variant="outline"
          loading={loading}
          onClick={async () => {
            setMoreError(false);
            try {
              await fetchMore({
                variables: { after: pageInfo.endCursor },
                updateQuery: (previous, { fetchMoreResult: next }) => ({
                  ...previous,
                  coreWarehouses: {
                    ...next.coreWarehouses,
                    edges: [...previous.coreWarehouses.edges, ...next.coreWarehouses.edges],
                  },
                }),
              });
            } catch {
              announce('Could not load more warehouses. Try again.');
              setMoreError(true);
            }
          }}
        >
          Load more warehouses
        </Button>
      )}
      {moreError && <p>Could not load more warehouses. Try again.</p>}
    </div>
  );
  const permissions = viewer.plantPermissions;
  return articleId ? (
    <StockDetail
      key={`${active.id}:${articleId}`}
      warehouse={active}
      articleId={articleId}
      toolbar={toolbar}
      canCount={permissions.includes('planning.stock:count')}
      canReadOrders={permissions.includes('planning.productionOrder:read')}
    />
  ) : (
    <StockArticles
      pageFocus={pageFocus}
      warehouseId={active.id}
      toolbar={toolbar}
      preview={preview}
      canCreate={permissions.includes('core.article:create')}
    />
  );
}
