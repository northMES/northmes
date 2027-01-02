// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { formatPlantDateTime } from '@northmes/contracts/format';
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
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
import type { Machine } from '../../equipment.graphql.ts';
import { MachineJobs } from './machine-jobs.graphql.ts';
import { CoreMachineOperations } from './machine-operations.graphql.ts';

const link =
  'inline-flex min-h-(--nm-target-min) items-center text-link underline underline-offset-2 hover:no-underline';

function usePage(equipmentId: string, noun: string) {
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors.at(-1);
  function changePage(updated: string[]) {
    setCursors(updated);
    announce(`${noun.charAt(0).toUpperCase()}${noun.slice(1)}, page ${updated.length + 1}.`);
  }
  return {
    variables: { equipmentId, ...(after && { after }) },
    controls: (info: { hasNextPage: boolean; endCursor: string | null } | undefined) => {
      const next = info?.hasNextPage && info.endCursor;
      if (!after && !next) return null;
      return (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            disabled={!after}
            onClick={() => changePage(cursors.slice(0, -1))}
          >
            Previous {noun}
          </Button>
          <span>Page {cursors.length + 1}</span>
          <Button
            variant="outline"
            disabled={!next}
            onClick={() => next && changePage([...cursors, next])}
          >
            Next {noun}
          </Button>
        </div>
      );
    },
  };
}

function useReadFeedback(noun: string, loading: boolean, failed: boolean) {
  const pending = `Loading ${noun}…`;
  const message = failed ? `Could not load ${noun}.` : loading ? pending : undefined;
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (message && message !== previous.current) announce(message);
    previous.current = message;
  }, [message]);
  return pending;
}

function ReadFailure({ retry }: { retry: () => Promise<unknown> }) {
  return (
    <p>
      Could not load this section.{' '}
      <Button variant="outline" onClick={() => void retry().catch(() => undefined)}>
        Try again
      </Button>
    </p>
  );
}

export function MachineOperationsSection({ machine }: { machine: Machine }) {
  const { plant } = useShell();
  const { variables, controls } = usePage(machine.id, 'operations');
  const { data, loading, error, refetch } = useQuery(CoreMachineOperations, {
    variables,
    fetchPolicy: 'no-cache',
  });
  const page = data?.coreMachineOperations;
  const pending = useReadFeedback('operations', loading || !page, !!error);
  const label = `Routing operations that may run on ${machine.name}`;
  return (
    <PageSection title="Allowed in">
      {error ? (
        <ReadFailure retry={() => refetch()} />
      ) : loading || !page ? (
        <p>{pending}</p>
      ) : !page.edges.length ? (
        <p>
          {variables.after ? 'No more operations.' : 'No routing operation names this machine.'}
        </p>
      ) : (
        <ScrollTable label={label}>
          <Table>
            <TableCaption className="sr-only">{label}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Article</TableHead>
                <TableHead scope="col">Operation</TableHead>
                <TableHead scope="col">Default machine</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.edges.map(({ node }) => (
                <TableRow key={node.id}>
                  <TableCell>
                    <Link
                      className={link}
                      aria-label={`Routing for ${node.articleNumber}, operation ${node.operationNumber} ${node.name}`}
                      to={
                        coreLinks.routings.routing({ plant, articleNumber: node.articleNumber })
                          .href
                      }
                    >
                      {node.articleNumber}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {node.operationNumber} {node.name}
                  </TableCell>
                  <TableCell>{node.isDefault ? 'Yes' : 'No'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollTable>
      )}
      {controls(page?.pageInfo)}
    </PageSection>
  );
}

export function MachineJobsSection({
  machine,
  timeZone,
  canOpenBoard,
}: {
  machine: Machine;
  timeZone: string | undefined;
  canOpenBoard: boolean;
}) {
  const { plant } = useShell();
  const { variables, controls } = usePage(machine.id, 'jobs');
  const { data, loading, error, refetch } = useQuery(MachineJobs, {
    variables,
    fetchPolicy: 'no-cache',
  });
  const page = data?.planningJobOrders;
  const pending = useReadFeedback('jobs', loading || !page, !!error);
  const rows = page?.edges.flatMap(({ node }) =>
    node.setupStartAt && node.endAt ? [{ ...node, start: node.setupStartAt, end: node.endAt }] : [],
  );
  const label = `Scheduled jobs on ${machine.name}`;
  const zone = timeZone ?? 'UTC';
  return (
    <PageSection
      title="Scheduled jobs"
      lead={`Open jobs in the committed plan. Times in ${zone}.`}
      actions={
        canOpenBoard ? (
          <Link className={link} to={planningLinks.board({ plant }, { source: 'plant' }).href}>
            Show on board
          </Link>
        ) : undefined
      }
    >
      {error ? (
        <ReadFailure retry={() => refetch()} />
      ) : loading || !page ? (
        <p>{pending}</p>
      ) : !rows?.length ? (
        <p>
          {variables.after || page.pageInfo.hasNextPage
            ? 'No scheduled jobs on this page.'
            : 'No open jobs are scheduled on this machine.'}
        </p>
      ) : (
        <ScrollTable label={label}>
          <Table>
            <TableCaption className="sr-only">{label}</TableCaption>
            <TableHeader>
              <TableRow>
                {['Job order', 'Operation', 'Setup start', 'End', 'Quantity', 'Status'].map(
                  (title) => (
                    <TableHead key={title} scope="col">
                      {title}
                    </TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((job) => (
                <TableRow key={job.id}>
                  <TableCell>
                    <Link
                      className={link}
                      aria-label={`Production order for job ${job.displayNumber}`}
                      to={
                        planningLinks.orders.order(
                          { plant, orderId: job.productionOrderId },
                          { source: 'plant' },
                        ).href
                      }
                    >
                      {job.displayNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{job.name}</TableCell>
                  <TableCell>
                    <time dateTime={job.start}>
                      {formatPlantDateTime(Date.parse(job.start), zone)}
                    </time>
                  </TableCell>
                  <TableCell>
                    <time dateTime={job.end}>{formatPlantDateTime(Date.parse(job.end), zone)}</time>
                  </TableCell>
                  <TableCell>{job.quantity}</TableCell>
                  <TableCell>{job.status}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollTable>
      )}
      {controls(page?.pageInfo)}
    </PageSection>
  );
}
