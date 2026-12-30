// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { useZodForm } from '../../../../ui/lib/use-zod-form.ts';
import { Skeleton } from '../../../../ui/primitives/skeleton.tsx';
import { ToolForm, type ToolValues, toolFormFields } from '../../components/tool-form/index.ts';
import { showRegisterSaveError } from '../../master-data/register-save-error.ts';
import { CoreTool, type Tool } from '../../tool.graphql.ts';
import { canChangeTool, isToolId, toolPageState } from '../../tool-states.tsx';
import { usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import { CoreUpdateTool } from './update-tool.graphql.ts';

/** The form's values as the tool holds them. */
function valuesOf(tool: Tool): ToolValues {
  return {
    code: tool.code,
    name: tool.name,
  };
}

interface EditorProps {
  readonly tool: Tool;
  readonly companyName: string;
}
function Editor({ tool, companyName }: EditorProps) {
  const client = useApolloClient();
  const { plant } = useShell();
  const navigate = useNavigate();
  const viewer = useViewer();
  const expectedVersion = useRef(tool.version);
  const [conflict, setConflict] = useState(false);
  const form = useZodForm(toolFormFields, { defaultValues: valuesOf(tool) });
  const [update] = useMutation(CoreUpdateTool);
  const toolPage = coreLinks.tools.tool({ plant, toolId: tool.id }).href;
  const company = tool.scope === 'company';

  const save = async (values: ToolValues) => {
    setConflict(false);
    const { code, name } = values;
    try {
      const { data: saved } = await update({
        variables: {
          input: {
            id: tool.id,
            expectedVersion: expectedVersion.current,
            code,
            name,
          },
        },
      });
      if (!saved) return;
      announce(`Tool ${saved.coreUpdateTool.code} saved`);
      await navigate({ to: toolPage, replace: true });
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) {
        setConflict(true);
        return;
      }
      showRegisterSaveError(form, error, values, {
        forbidden: company
          ? 'You do not have permission to change company tools. They belong to the company, so the change needs the permission there.'
          : 'You do not have permission to change tools at this plant.',
      });
    }
  };

  const onReload = async () => {
    const saved = await client
      .query({
        query: CoreTool,
        variables: { id: tool.id },
        fetchPolicy: 'network-only',
      })
      .then(({ data: answer }) => answer?.coreTool ?? undefined)
      .catch(() => undefined);
    if (saved === undefined) {
      form.setError('root.server', {
        type: 'server',
        message: 'Could not reload the tool. Your entries are kept. Try again.',
      });
      return;
    }
    form.reset(valuesOf(saved));
    expectedVersion.current = saved.version;
    setConflict(false);
    document.getElementById(fieldId('name'))?.focus();
  };

  const archived = tool.archivedAt !== null;
  const allowed = canChangeTool(viewer, tool, 'update');
  const notes = [
    ...(company
      ? [`${tool.code} is a company tool: a change here applies at every plant of ${companyName}.`]
      : []),
    ...(archived ? [`${tool.code} is archived. Restore it on its page to change it.`] : []),
    ...(!archived && !allowed
      ? [
          company
            ? 'You may read this tool but not change it: a change to a company tool needs the permission at the company.'
            : 'You may read this tool but not change it.',
        ]
      : []),
  ];
  return (
    <ToolForm
      form={form}
      onSave={save}
      cancelHref={toolPage}
      companyTool={company}
      notes={notes}
      conflict={conflict ? { onReload } : undefined}
      editable={!archived && allowed}
    />
  );
}

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
        <Skeleton aria-hidden className="h-4 w-32 rounded-sm bg-accent" />
        <div className="grid gap-4 sm:grid-cols-2">
          {['code', 'name'].map((field) => (
            <div key={field} className="flex flex-col gap-2">
              <Skeleton aria-hidden className="h-3 w-20 rounded-sm bg-accent" />
              <Skeleton aria-hidden className="h-9 w-full rounded-md bg-accent" />
            </div>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">Loading the tool.</p>
    </div>
  );
}

export function EditToolScreen() {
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
  const toolPage = coreLinks.tools.tool({ plant, toolId }).href;
  const state = toolPageState({
    plant,
    plantName: places.plant?.name ?? 'the plant',
    tool,
    restLoaded: viewer.loaded,
    error: error ?? viewer.error,
    retry: () =>
      Promise.all([
        error === undefined ? undefined : refetch(),
        viewer.error === undefined ? undefined : viewer.retry(),
      ]),
  });
  const title = tool ? `Tool ${tool.code}` : 'Tool';
  return (
    <PageFrame
      title={`Edit ${title.charAt(0).toLowerCase()}${title.slice(1)}`}
      crumbs={[
        { label: 'Tools', href: coreLinks.tools({ plant }).href },
        { label: title, href: toolPage },
      ]}
      currentCrumb="Edit"
      meta={tool ? <span className="text-sm text-muted-foreground">{tool.name}</span> : undefined}
      state={state}
    >
      {state.status === 'loading' && <FormSkeleton />}
      {state.status === 'ready' && tool && (
        // A reloaded or another tool gets a fresh form, so its entries never carry over.
        <Editor key={tool.id} tool={tool} companyName={places.company?.name ?? 'the company'} />
      )}
    </PageFrame>
  );
}
