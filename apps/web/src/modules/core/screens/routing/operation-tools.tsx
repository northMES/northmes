// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import type { ToolAssignment } from '../../operation-tools.graphql.ts';
import type { MeasuredOperation } from '../../routings-data.ts';
import { OperationToolDialog } from './operation-tool-dialog.tsx';

export function OperationTools({
  operation,
  links,
  manage,
  refresh,
}: {
  operation: MeasuredOperation;
  links: readonly ToolAssignment[];
  manage: boolean;
  refresh: () => Promise<void>;
}) {
  const { plant } = useShell();
  return (
    <div className="grid gap-2 text-sm">
      <h3 className="font-semibold">Allowed tools</h3>
      {!links.length ? (
        <p>No tools assigned at this plant.</p>
      ) : (
        <ul>
          {links.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center gap-3 py-1">
              <Link
                className="text-link underline"
                to={coreLinks.tools.tool({ plant, toolId: link.toolId }).href}
              >
                {link.code} {link.name}
              </Link>
              {link.archived && <span>Archived</span>}
              <span>
                {link.piecesPerCycle === null
                  ? 'No override'
                  : `${decimal(link.piecesPerCycle)} pieces per cycle`}
              </span>
              {manage && (
                <>
                  {!link.archived && (
                    <OperationToolDialog action="Edit" link={link} refresh={refresh} />
                  )}
                  <OperationToolDialog action="Remove" link={link} refresh={refresh} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {manage && (
        <div>
          <OperationToolDialog action="Add" operation={operation} links={links} refresh={refresh} />
        </div>
      )}
    </div>
  );
}

function decimal(text: string) {
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}
