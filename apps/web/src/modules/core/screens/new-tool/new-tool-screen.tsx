// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { useZodForm } from '../../../../ui/lib/use-zod-form.ts';
import {
  type ScopeChoice,
  ToolForm,
  type ToolValues,
  toolFormFields,
} from '../../components/tool-form/index.ts';
import { showRegisterSaveError } from '../../master-data/register-save-error.ts';
import { CoreTool, type Tool } from '../../tool.graphql.ts';
import { createToolForbiddenState } from '../../tool-states.tsx';
import { usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import { CoreCreateTool } from './create-tool.graphql.ts';

const permission = 'core.tool:create';

export function NewToolScreen() {
  const { plant } = useShell();
  const navigate = useNavigate();
  const viewer = useViewer();
  const places = usePlaces();
  const [id] = useState(() => uuidv7());
  const [saved, setSaved] = useState<Tool>();
  const plantName = places.plant?.name ?? 'the plant';
  const scopes: ScopeChoice[] = [
    ...(viewer.can(permission) ? [{ value: 'plant' as const, label: plantName }] : []),
    ...(viewer.canAtCompany(permission)
      ? [
          {
            value: 'company' as const,
            label: `${places.company?.name ?? 'The company'}, for every plant of it`,
          },
        ]
      : []),
  ];
  const form = useZodForm(toolFormFields, {
    defaultValues: { code: '', name: '' },
  });
  const firstScope = scopes[0]?.value;
  // The first scope the user may create at, once the viewer's permissions are in.
  useEffect(() => {
    if (firstScope !== undefined && form.getValues('scope') === undefined) {
      form.setValue('scope', firstScope);
    }
  }, [firstScope, form]);
  const [create] = useMutation(CoreCreateTool, {
    // The tool's page opens on the answer, and every list reads the tools again.
    update: (cache, { data: answer }) => {
      if (!answer) return;
      const tool = answer.coreCreateTool;
      cache.writeQuery({
        query: CoreTool,
        variables: { id: tool.id },
        data: { coreTool: tool },
      });
      cache.evict({ fieldName: 'coreTools' });
      cache.gc();
    },
  });
  const tools = coreLinks.tools({ plant }).href;

  const save = async (values: ToolValues) => {
    const { code, name, scope = firstScope ?? 'plant' } = values;
    try {
      const { data: created } = await create({
        variables: { input: { id, scope, code, name } },
      });
      if (!created) return;
      const tool = created.coreCreateTool;
      // A retry with the same id returns the first successful create (ADR 0012).
      if (tool.code !== code || tool.name !== name || tool.scope !== scope) {
        setSaved(tool);
        return;
      }
      announce(`Tool ${tool.code} created`);
      await navigate({
        to: coreLinks.tools.tool({ plant, toolId: tool.id }).href,
        replace: true,
      });
    } catch (error) {
      showRegisterSaveError(form, error, values, {
        forbidden:
          scope === 'company'
            ? 'You do not have permission to create company tools. They belong to the company, so it needs the permission there.'
            : 'You do not have permission to create tools at this plant.',
      });
    }
  };

  let state: PageState = { status: 'ready' };
  if (viewer.error !== undefined) {
    state = {
      status: 'error',
      title: 'Could not open New tool',
      error: viewer.error,
      onRetry: viewer.retry,
    };
  } else if (!viewer.loaded) {
    state = { status: 'loading' };
  } else if (scopes.length === 0) {
    state = createToolForbiddenState(plantName);
  }
  return (
    <PageFrame title="New tool" crumbs={[{ label: 'Tools', href: tools }]} state={state}>
      {state.status === 'ready' && (
        <ToolForm
          form={form}
          onSave={save}
          cancelHref={tools}
          scopes={scopes}
          editable={!saved}
          recovery={
            saved && {
              code: saved.code,
              name: saved.name,
              scope: saved.scope,
              href: coreLinks.tools.tool({ plant, toolId: saved.id }).href,
            }
          }
        />
      )}
    </PageFrame>
  );
}
