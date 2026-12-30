// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { useEveryPage } from '../../master-data/use-every-page.ts';
import { CoreOperationTools } from '../../operation-tools.graphql.ts';

export function ToolUsages({ toolId }: { toolId: string }) {
  const { plant } = useShell();
  const { data, error, loading, refetch, pageError, retryPage } = useEveryPage(
    CoreOperationTools,
    'coreOperationTools',
    { toolId },
    'cache-and-network',
  );
  const page = data?.coreOperationTools;
  const message =
    error || pageError
      ? 'Could not load operations.'
      : loading || !page || page.pageInfo.hasNextPage
        ? 'Loading operations…'
        : !page.edges.length
          ? 'No operations use this tool at this plant.'
          : undefined;
  const count = page?.edges.length;
  const feedback =
    message ??
    (count === 1
      ? '1 operation uses this tool at this plant.'
      : `${count} operations use this tool at this plant.`);
  useEffect(() => announce(feedback), [feedback]);
  return (
    <PageSection title="Operations at this plant">
      {error || pageError ? (
        <div>
          {message}{' '}
          <Button
            variant="outline"
            onClick={() => void (pageError ? retryPage() : refetch().catch(() => undefined))}
          >
            Try again
          </Button>
        </div>
      ) : message || !page ? (
        <p>{message}</p>
      ) : (
        <ul>
          {page.edges.map(({ node }) => (
            <li key={node.id}>
              <Link
                className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center text-link underline"
                to={coreLinks.routings.routing({ plant, articleNumber: node.articleNumber }).href}
              >
                {node.articleNumber}, operation {node.operationNumber}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}
