// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Archive, Pencil } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { CoreTool } from '../../tool.graphql.ts';
import { canChangeTool, isToolId, toolPageState } from '../../tool-states.tsx';
import { usePlaces } from '../../use-places.ts';
import { useTools } from '../../use-tools.ts';
import { useViewer } from '../../use-viewer.ts';
import { ToolActions } from './tool-actions.tsx';
import { ToolUsages } from './tool-usages.tsx';

function Term({ term, children }: { readonly term: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold text-muted-foreground">{term}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function ToolScreen() {
  const { toolId = '' } = useParams({ strict: false });
  return isToolId(toolId) ? <ToolDetail toolId={toolId} /> : <ToolByCode code={toolId} />;
}

/** Preview links used the code. Search also matches names and partial codes. */
function ToolByCode({ code }: { readonly code: string }) {
  const { plant } = useShell();
  const places = usePlaces();
  const navigate = useNavigate();
  const { data, loading, error, refetch, pageError, retryPage } = useTools(true, code);
  const page = data?.coreTools;
  const id = page?.edges.find(({ node }) => node.code.toLowerCase() === code.toLowerCase())?.node
    .id;
  useEffect(() => {
    if (id && !loading && !error) {
      void navigate({ to: coreLinks.tools.tool({ plant, toolId: id }).href, replace: true });
    }
  }, [id, loading, error, navigate, plant]);
  const state = toolPageState({
    plant,
    plantName: places.plant?.name ?? 'the plant',
    tool: !loading && page && !page.pageInfo.hasNextPage && !id && !error ? null : undefined,
    restLoaded: true,
    error: error ?? pageError,
    retry: pageError ? retryPage : () => refetch(),
  });
  return (
    <PageFrame
      title={`Tool ${code}`}
      crumbs={[{ label: 'Tools', href: coreLinks.tools({ plant }).href }]}
      state={state}
    >
      {null}
    </PageFrame>
  );
}

function ToolDetail({ toolId }: { readonly toolId: string }) {
  const { plant } = useShell();
  const { data, error, refetch } = useQuery(CoreTool, {
    variables: { id: toolId },
  });
  const places = usePlaces();
  const viewer = useViewer();
  const tool = data?.coreTool;
  const plantName = places.plant?.name ?? 'the plant';
  const companyName = places.company?.name ?? 'the company';
  const back = coreLinks.tools({ plant }).href;

  const state = toolPageState({
    plant,
    plantName,
    tool,
    restLoaded: viewer.loaded,
    error: error ?? viewer.error,
    retry: () =>
      Promise.all([
        error === undefined ? undefined : refetch(),
        viewer.error === undefined ? undefined : viewer.retry(),
      ]),
  });
  const editable = tool && tool.archivedAt === null && canChangeTool(viewer, tool, 'update');
  return (
    <PageFrame
      title={tool ? `Tool ${tool.code}` : 'Tool'}
      crumbs={[{ label: 'Tools', href: back }]}
      state={state}
      actions={
        tool ? (
          <>
            {editable && (
              <Link
                to={coreLinks.tools.tool.edit({ plant, toolId: tool.id }).href}
                className={buttonVariants({ variant: 'outline' })}
              >
                <Pencil aria-hidden />
                Edit tool
              </Link>
            )}
            <ToolActions tool={tool} />
          </>
        ) : undefined
      }
      meta={tool ? <span className="text-sm text-muted-foreground">{tool.name}</span> : undefined}
    >
      {state.status === 'ready' && tool && (
        <>
          {tool.archivedAt !== null && (
            <p>
              <StatusBadge tone="neutral" icon={Archive}>
                Archived
              </StatusBadge>
            </p>
          )}
          <PageSection title="Tool">
            <dl className="grid gap-4 sm:grid-cols-2">
              <Term term="Code">
                <span className="font-mono">{tool.code}</span>
              </Term>
              <Term term="Name">{tool.name}</Term>
            </dl>
          </PageSection>
          <PageSection title="Scope">
            <p className="text-sm">
              {tool.scope === 'company'
                ? `Every plant of ${companyName} can use this tool.`
                : `Only ${plantName} can use this tool.`}
            </p>
          </PageSection>
          <p className="text-xs text-muted-foreground">
            Editing the code or name keeps the same scope and page address.
          </p>
          {viewer.can('core.routing:read') &&
            viewer.can('core.article:read') &&
            viewer.can('core.tool:read') && <ToolUsages toolId={tool.id} />}
        </>
      )}
    </PageFrame>
  );
}
