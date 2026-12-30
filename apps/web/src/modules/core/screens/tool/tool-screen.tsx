// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useParams } from '@tanstack/react-router';
import { Archive, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { CoreTool } from '../../tool.graphql.ts';
import { canChangeTool, isToolId, toolPageState } from '../../tool-states.tsx';
import { usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import { ToolActions } from './tool-actions.tsx';

function Term({ term, children }: { readonly term: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold text-muted-foreground">{term}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function ToolScreen() {
  const { plant } = useShell();
  const { toolId = '' } = useParams({ strict: false });
  const valid = isToolId(toolId);
  const { data, error, refetch } = useQuery(CoreTool, {
    variables: { id: toolId },
    skip: !valid,
  });
  const places = usePlaces();
  const viewer = useViewer();
  // An old link by the tool's code names no tool.
  const tool = !valid ? null : data === undefined ? undefined : data.coreTool;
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
        </>
      )}
    </PageFrame>
  );
}
