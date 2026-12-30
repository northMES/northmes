// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { Link } from '@tanstack/react-router';
import { Lock } from 'lucide-react';
import { z } from 'zod';
import type { PageState } from '../../ui/components/page-frame/index.ts';
import { isForbidden } from '../../ui/lib/graphql-errors.ts';
import { buttonVariants } from '../../ui/primitives/button.tsx';
import { readForbiddenState } from './no-access.tsx';
import type { Tool } from './tool.graphql.ts';
import type { Viewer } from './use-viewer.ts';

/** The actions on a tool that need a permission where the tool sits. */
type ToolAction = 'update' | 'archive';

/**
 * Whether the user may change the tool: a company tool needs the permission at the company, a
 * plant tool at the plant, where a role at the company counts too (ADR 0007). The API checks it
 * again on every change.
 */
export function canChangeTool(
  viewer: Viewer,
  tool: Pick<Tool, 'scope'>,
  action: ToolAction,
): boolean {
  const permission = `core.tool:${action}`;
  return tool.scope === 'company' ? viewer.canAtCompany(permission) : viewer.can(permission);
}

/** Whether a route's tool segment is an id; an old link by code is none (ADR 0062). */
export function isToolId(segment: string): boolean {
  return z.uuid().safeParse(segment).success;
}

/**
 * The state of a tool's page or its edit form (design #729, TO4): no access, a failed
 * load of the tool or of the user's permissions, loading until the tool and the rest the page
 * shows are in, or a tool the plant does not see, with the way back to the list.
 */
export function toolPageState({
  plant,
  plantName,
  tool,
  restLoaded,
  error,
  retry,
}: {
  readonly plant: string;
  readonly plantName: string;
  /** The tool, null for an id the plant does not see, undefined until the answer is in. */
  readonly tool: Tool | null | undefined;
  /** The rest the page shows is in: the user's permissions. */
  readonly restLoaded: boolean;
  /** The error of the tool's read, or of the user's permissions. */
  readonly error: unknown;
  /** Asks again for whatever failed. */
  readonly retry: () => Promise<unknown>;
}): PageState {
  if (tool === undefined && isForbidden(error)) {
    return readForbiddenState('tools', plantName);
  }
  if (error !== undefined && (tool === undefined || !restLoaded)) {
    return {
      status: 'error',
      title: 'Could not load the tool',
      error,
      onRetry: retry,
    };
  }
  if (tool === undefined || !restLoaded) return { status: 'loading' };
  if (tool === null) {
    return {
      status: 'empty',
      title: 'This tool does not exist or you cannot see it',
      description: 'The link may be out of date, or the tool belongs to another plant.',
      action: (
        <Link
          to={coreLinks.tools({ plant }).href}
          className={buttonVariants({ variant: 'outline' })}
        >
          Back to Tools
        </Link>
      ),
    };
  }
  return { status: 'ready' };
}

/** The state of the new tool page for a user who may create a tool nowhere here. */
export function createToolForbiddenState(plantName: string): PageState {
  return {
    status: 'empty',
    icon: Lock,
    title: `You need the permission to create tools in ${plantName}`,
    description: 'Ask your plant admin for a role that can create tools.',
  };
}
