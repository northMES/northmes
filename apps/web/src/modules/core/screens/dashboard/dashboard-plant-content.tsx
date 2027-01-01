// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { announceWhileVisible } from '../../../../ui/lib/announce.ts';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { useViewer } from '../../use-viewer.ts';
import { DashboardArticles } from './dashboard-articles.graphql.ts';
import { DashboardMachines } from './dashboard-machines.graphql.ts';
import { DashboardOrders } from './dashboard-orders.graphql.ts';
import { sources } from './dashboard-sources.ts';

function Pending({
  title,
  error,
  retry,
}: {
  title: string;
  error: unknown;
  retry: () => Promise<unknown>;
}) {
  const forbidden = !!error && isForbidden(error);
  const message = !error
    ? 'Loading widget…'
    : forbidden
      ? 'You do not have access to this widget.'
      : 'Could not load widget.';
  useEffect(() => announceWhileVisible(`${title}: ${message}`), [title, message]);
  if (!error || forbidden) return <p aria-busy={!error}>{message}</p>;
  return (
    <div>
      {message}{' '}
      <Button variant="outline" onClick={() => void retry().catch(() => {})}>
        Try again
      </Button>
    </div>
  );
}

function Articles({ title }: { title: string }) {
  const { data, error, refetch } = useQuery(DashboardArticles, { fetchPolicy: 'network-only' });
  if (!data) return <Pending title={title} error={error} retry={refetch} />;
  return (
    <p className="font-mono text-3xl font-semibold tabular-nums">{data.coreArticles.totalCount}</p>
  );
}

function Orders({ title, showArticle }: { title: string; showArticle: boolean }) {
  const { plant } = useShell();
  const lang = useDataLanguage();
  const { data, error, refetch } = useQuery(DashboardOrders, {
    fetchPolicy: 'network-only',
    variables: { showArticle },
  });
  if (!data) return <Pending title={title} error={error} retry={refetch} />;
  const { edges, totalCount } = data.planningProductionOrderList;
  if (!totalCount) return <p>No production orders yet.</p>;
  return (
    <>
      <p className="text-muted-foreground">
        Showing {edges.length} of {totalCount} orders
      </p>
      <ul className="divide-y divide-border">
        {edges.map(({ node }) => (
          <li className="flex flex-wrap justify-between gap-2 py-2" key={node.id}>
            {showArticle && node.article && (
              <div className="w-full wrap-anywhere">
                <span lang={lang} className="font-semibold">
                  {node.article.name}
                </span>{' '}
                <span className="font-mono text-muted-foreground">{node.article.code}</span>
              </div>
            )}
            <Link
              className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center font-mono wrap-anywhere text-link underline"
              to={planningLinks.orders.order({ plant, orderId: node.id }, { source: 'plant' }).href}
            >
              {node.number}
            </Link>
            <span className="capitalize">
              {node.status === 'released'
                ? 'Released'
                : node.status === 'planned'
                  ? 'Planned'
                  : node.status}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Machines({ title, chart }: { title: string; chart: boolean }) {
  const { data, error, refetch } = useQuery(DashboardMachines, { fetchPolicy: 'network-only' });
  if (!data) return <Pending title={title} error={error} retry={refetch} />;
  const { machines, totalCount, plannableCount } = data.coreDashboardMachines;
  if (!totalCount) return <p>No active machines.</p>;
  if (chart) {
    const bars = [
      { label: 'Plannable', count: plannableCount },
      { label: 'Not plannable', count: totalCount - plannableCount },
    ];
    return (
      <ul className="space-y-4">
        {bars.map(({ label, count }) => (
          <li key={label}>
            {label}: {count}
            <div aria-hidden className="mt-1 rounded bg-muted">
              <div
                className="h-4 rounded bg-primary"
                style={{ width: `${(100 * count) / totalCount}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <table className="w-full text-left wrap-anywhere">
      <caption className="text-left text-muted-foreground">
        Showing {machines.length} of {totalCount} active machines
      </caption>
      <thead>
        <tr>
          <th scope="col">Code</th>
          <th scope="col">Name</th>
          <th scope="col">Plannable</th>
        </tr>
      </thead>
      <tbody>
        {machines.map((node) => (
          <tr key={node.id} className="border-t border-border">
            <td className="py-2 font-mono">{node.code}</td>
            <td>{node.name}</td>
            <td>{node.isPlannable ? 'Yes' : 'No'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DashboardPlantContent({
  type,
  title,
}: {
  type: keyof typeof sources;
  title: string;
}) {
  const viewer = useViewer();
  const source = sources[type];
  if (!viewer.loaded) return <Pending title={title} error={viewer.error} retry={viewer.retry} />;
  if (!viewer.can(source.permission))
    return <p>You do not have access to {source.name.toLowerCase()}.</p>;
  return (
    <>
      {title !== source.name && <p className="text-muted-foreground">Source: {source.name}</p>}
      {type === 'VALUE' ? (
        <Articles title={title} />
      ) : type === 'LIST' ? (
        <Orders title={title} showArticle={viewer.can('core.article:read')} />
      ) : (
        <Machines title={title} chart={type === 'CHART'} />
      )}
    </>
  );
}
