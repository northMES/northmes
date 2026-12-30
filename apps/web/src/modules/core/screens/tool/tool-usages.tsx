// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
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
  return (
    <PageSection title="Operations at this plant">
      {error || pageError ? (
        <div>
          Could not load operations.{' '}
          <Button variant="outline" onClick={() => void (pageError ? retryPage() : refetch())}>
            Try again
          </Button>
        </div>
      ) : loading || !page || page.pageInfo.hasNextPage ? (
        <p role="status">Loading operations…</p>
      ) : !page.edges.length ? (
        <p>No operations use this tool at this plant.</p>
      ) : (
        <ul>
          {page.edges.map(({ node }) => (
            <li key={node.id}>
              <Link
                className="text-link underline"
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
