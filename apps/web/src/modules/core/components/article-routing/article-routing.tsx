// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import { useId } from 'react';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { RoutingsForbidden } from '../../routings-data.ts';
import { useRoutings } from '../../routings-source-context.ts';
import { AddOperationDialog } from './add-operation-dialog.tsx';

/**
 * The Routing section of an article's page (design #729, RO1 and RO6): the active routing of the
 * article by its number, with the count of its operations and the way to it, or that the article
 * has none.
 */
export function ArticleRouting({
  articleId,
  code,
  name,
  canManage,
}: {
  readonly articleId: string;
  readonly code: string;
  readonly name: string;
  readonly canManage: boolean;
}) {
  const { plant } = useShell();
  const language = useDataLanguage();
  const id = useId();
  const { snapshot, error, retry } = useRoutings(undefined, { articleNumber: code });
  const routing = snapshot?.routings.find((each) => each.articleNumber === code);
  const fixture = snapshot?.persisted ? undefined : snapshot?.fixture;
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-6 text-card-foreground"
    >
      <h2 id={id} className="text-base font-semibold">
        Routing
      </h2>
      {snapshot === undefined && error instanceof RoutingsForbidden ? (
        <p className="text-sm text-muted-foreground">
          You need the permission to read routings at this plant.
        </p>
      ) : snapshot === undefined && error !== undefined ? (
        <p className="text-sm text-destructive">
          The routing could not be loaded. Reload the page to try again.
        </p>
      ) : snapshot === undefined ? (
        <p className="text-sm text-muted-foreground">Loading the routing.</p>
      ) : routing === undefined ? (
        <p className="text-sm text-muted-foreground">
          {fixture === undefined ? (
            <>
              No routing is available for <span lang={language}>{name}</span> at this plant.
            </>
          ) : (
            <>
              The fixture {fixture} has no routing for <span lang={language}>{name}</span>.
            </>
          )}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {'operationCount' in routing
              ? `${routing.operationCount} operation${routing.operationCount === 1 ? '' : 's'}.`
              : `ERP routing version ${routing.erpVersion}, ${routing.operations.length} operation${routing.operations.length === 1 ? '' : 's'}.`}
          </p>
          <Link
            to={coreLinks.routings.routing({ plant, articleNumber: routing.articleNumber }).href}
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'h-auto min-h-(--nm-control-height) max-w-full self-start py-1.5 wrap-anywhere whitespace-normal',
            )}
          >
            <span>
              Open the routing of <span lang={language}>{routing.articleName}</span>
            </span>
          </Link>
        </>
      )}
      {snapshot?.persisted && canManage && (
        <AddOperationDialog
          articleId={articleId}
          code={code}
          first={routing === undefined}
          refresh={retry}
        />
      )}
    </section>
  );
}
