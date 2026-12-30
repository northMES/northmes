// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ApolloCache } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { RegisterArchiveActions } from '../../master-data/register-archive-actions.tsx';
import type { Tool } from '../../tool.graphql.ts';
import { canChangeTool } from '../../tool-states.tsx';
import { useViewer } from '../../use-viewer.ts';
import { CoreArchiveTool } from './archive-tool.graphql.ts';
import { CoreRestoreTool } from './restore-tool.graphql.ts';

/**
 * The tool page's Archive on an active tool and Restore on an archived one, for a holder of
 * core.tool:archive where the tool sits: at the company for a company tool, at the
 * plant for the plant's own.
 */
export function ToolActions({ tool }: { readonly tool: Tool }) {
  const viewer = useViewer();
  // The tool's page shows the answer; the lists read the tools again when they next open.
  const options = {
    update: (cache: ApolloCache) => {
      cache.evict({ fieldName: 'coreTools' });
      cache.gc();
    },
  };
  const [archive] = useMutation(CoreArchiveTool, options);
  const [restore] = useMutation(CoreRestoreTool, options);
  if (!canChangeTool(viewer, tool, 'archive')) return null;
  const variables = { input: { id: tool.id, expectedVersion: tool.version } };
  return (
    <RegisterArchiveActions
      label="tool"
      code={tool.code}
      archived={tool.archivedAt !== null}
      archive={() => archive({ variables })}
      restore={() => restore({ variables })}
      archiveDescription="Archived tools keep their codes and are hidden from the list by default."
      restoreDescription="The tool appears in the list again."
      forbidden={(verb) =>
        tool.scope === 'company'
          ? `You do not have permission to ${verb} company tools. They belong to the company, so it needs the permission there.`
          : `You do not have permission to ${verb} tools at this plant.`
      }
    />
  );
}
