// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatNumber, type Presentation } from '@northmes/contracts/format';
import { coreLinks } from '@northmes/core-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef } from 'react';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/primitives/table.tsx';
import { ScrollTable } from '../../components/scroll-table/index.ts';
import type { MeasuredOperation, PlantRoutings } from '../../routings-data.ts';
import { useViewer } from '../../use-viewer.ts';
import { AssignMachineDialog } from './assign-machine-dialog.tsx';
import { OperationTools } from './operation-tools.tsx';

const units = {
  SECOND: 's',
  MINUTE: 'min',
  HOUR: 'h',
  PIECES_PER_HOUR: 'pcs/h',
  PIECES_PER_MINUTE: 'pcs/min',
};
type Entry = MeasuredOperation['cycleTimeEntry'] | MeasuredOperation['retoolTimeEntry'];

function measured(entry: Entry, formats: Presentation) {
  return entry === null
    ? 'Not set'
    : `${formatNumber(entry.value, formats, { decimals: 20 })} ${units[entry.unit]}`;
}

function cycle(entry: Entry, seconds: number, formats: Presentation) {
  return entry?.unit === 'SECOND'
    ? measured(entry, formats)
    : `${formatNumber(Number(seconds.toPrecision(8)), formats, { decimals: 20 })} s (entered as ${measured(entry, formats)})`;
}

function values(operation: MeasuredOperation, formats: Presentation) {
  return {
    'Cycle time': cycle(operation.cycleTimeEntry, operation.cycleTime, formats),
    Retool: measured(operation.retoolTimeEntry, formats),
    'Fixed time': measured(operation.fixedTimeEntry, formats),
    'Lead time': measured(operation.leadTimeEntry, formats),
    'OEE target':
      operation.oeeTargetRatio === null
        ? 'Not set'
        : `${formatNumber(operation.oeeTargetRatio * 100, formats, { decimals: 7 })} %`,
    'Pieces per cycle': formatNumber(operation.piecesPerCycle, formats),
    'Cycles per piece': formatNumber(operation.cyclesPerPiece, formats),
    'Send-ahead': formatNumber(operation.sendAheadQuantity, formats),
  };
}

export function RoutingDetails({
  articleNumber,
  operations,
  machines,
  tools,
  refresh,
}: NonNullable<PlantRoutings['detail']> & { articleNumber: string; refresh: () => Promise<void> }) {
  const { plant } = useShell();
  const formats = usePresentation();
  const viewer = useViewer();
  const firstHeading = useId();
  function retryPermissions() {
    // The retry button disappears while permissions load. Keep focus in the routing.
    const heading = document.getElementById(firstHeading);
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
    void viewer.retry().catch(() => undefined);
  }
  const pending = useRef<string | undefined>(undefined);
  // The retry promise settles on failure too. Only a new assignment list confirms the refresh.
  useEffect(() => {
    if (pending.current && tools !== 'forbidden') announce(pending.current);
    pending.current = undefined;
  }, [tools]);
  function refreshTools(message: string) {
    pending.current = message;
    return refresh();
  }
  const canReadTools =
    viewer.can('core.tool:read') &&
    viewer.can('core.article:read') &&
    viewer.can('core.routing:read');
  const permissionStatus =
    viewer.error !== undefined
      ? 'Could not load permissions.'
      : !viewer.loaded
        ? 'Loading permissions…'
        : undefined;
  const denied = tools === 'forbidden' || (viewer.loaded && !canReadTools);
  useEffect(() => {
    if (operations.length && permissionStatus) announce(permissionStatus);
  }, [permissionStatus, operations.length]);
  const canAssign =
    viewer.can('core.routing:assignEquipment') &&
    viewer.can('core.routing:read') &&
    viewer.can('core.equipment:read');
  if (!operations.length) return <p>No operations are available for this routing.</p>;
  const grouped =
    machines === 'forbidden' ? undefined : Map.groupBy(machines, (m) => m.routingOperationId);
  const byOperation =
    tools === 'forbidden' ? undefined : Map.groupBy(tools, (t) => t.routingOperationId);
  return (
    <>
      {!grouped && <p>You need permission to read machines at this plant.</p>}
      {denied && <p>You need permission to read tools at this plant.</p>}
      {permissionStatus && <p>{permissionStatus}</p>}
      {viewer.error !== undefined && (
        <Button variant="outline" onClick={retryPermissions}>
          Try again
        </Button>
      )}
      {operations.map((operation, index) => {
        const rates = values(operation, formats);
        const allowed = grouped?.get(operation.id);
        return (
          <PageSection
            key={operation.id}
            id={index === 0 ? firstHeading : ''}
            title={`Operation ${operation.operationNumber} ${operation.name}`}
            actions={
              viewer.canAtCompany('core.routing:manage') &&
              viewer.can('core.article:read') &&
              viewer.can('core.routing:read') && (
                <Link
                  className={buttonVariants({ variant: 'outline' })}
                  to={
                    coreLinks.routings.routing.editOperation({
                      plant,
                      articleNumber,
                      sequence: String(operation.operationNumber),
                    }).href
                  }
                >
                  Edit operation {operation.operationNumber}
                </Link>
              )
            }
          >
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(rates).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="font-mono">{value}</dd>
                </div>
              ))}
            </dl>
            {grouped &&
              (!allowed ? (
                <p>No active machines assigned at this plant.</p>
              ) : (
                <>
                  <h3 className="text-sm font-semibold">Allowed machines</h3>
                  <ScrollTable label={`Allowed machines of operation ${operation.operationNumber}`}>
                    <Table>
                      <TableCaption className="sr-only">
                        Allowed machines of operation {operation.operationNumber}
                      </TableCaption>
                      <TableHeader>
                        <TableRow>
                          {[
                            'Machine',
                            'Default',
                            'Cycle time',
                            'Retool',
                            'Pieces per cycle',
                            'Cycles per piece',
                          ].map((label) => (
                            <TableHead scope="col" key={label}>
                              {label}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {allowed.map((machine) => (
                          <TableRow key={machine.id}>
                            <TableCell>
                              {machine.machineCode} {machine.machineName}
                            </TableCell>
                            <TableCell>{machine.isDefault ? 'Yes' : 'No'}</TableCell>
                            <TableCell>
                              {machine.cycleTime === null
                                ? `Inherited: ${rates['Cycle time']}`
                                : cycle(machine.cycleTimeEntry, machine.cycleTime, formats)}
                            </TableCell>
                            <TableCell>
                              {machine.retoolTimeEntry === null
                                ? `Inherited: ${rates.Retool}`
                                : measured(machine.retoolTimeEntry, formats)}
                            </TableCell>
                            <TableCell>
                              {machine.piecesPerCycle === null
                                ? `Inherited: ${rates['Pieces per cycle']}`
                                : formatNumber(machine.piecesPerCycle, formats)}
                            </TableCell>
                            <TableCell>
                              {machine.cyclesPerPiece === null
                                ? `Inherited: ${rates['Cycles per piece']}`
                                : formatNumber(machine.cyclesPerPiece, formats)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollTable>
                </>
              ))}
            {grouped && canAssign && (
              <AssignMachineDialog
                operation={operation}
                assigned={allowed ?? []}
                refresh={refresh}
              />
            )}
            {byOperation && canReadTools && (
              <OperationTools
                operation={operation}
                links={byOperation.get(operation.id) ?? []}
                manage={viewer.canAtCompany('core.routing:manage')}
                refresh={refreshTools}
              />
            )}
          </PageSection>
        );
      })}
    </>
  );
}
