// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { skipToken, useQuery } from '@apollo/client/react';
import { formatDuration, formatNumber, type Presentation } from '@northmes/contracts/format';
import { resolveWallClock } from '@northmes/planning-domain';
import { usePresentation } from '@northmes/ui';
import { type PlantTime, usePlantTime } from '@northmes/web-sdk';
import { useEffect, useRef, useState } from 'react';
import { Temporal } from 'temporal-polyfill';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { frameRefresh } from '../../board-refresh.ts';
import { useBoardRefresh } from '../../use-board-refresh.ts';
import { PlanningWorkload, type PlanningWorkloadQuery } from './planning-workload.graphql.ts';
import { WorkloadClock } from './workload-clock.graphql.ts';
import { WorkloadMachines } from './workload-machines.graphql.ts';

type Row = PlanningWorkloadQuery['planningWorkload'][number];
const hours = (seconds: number) => formatDuration(seconds, { form: 'hours' });
const columns = (time: PlantTime, formats: Presentation): DataTableColumn<Row>[] => [
  { id: 'day', header: 'Production day', cell: (r) => time.formatDate(r.label) },
  { id: 'machine', header: 'Machine', cell: (r) => r.equipment },
  { id: 'available', header: 'Available', numeric: true, cell: (r) => hours(r.availableS) },
  { id: 'loaded', header: 'Loaded', numeric: true, cell: (r) => hours(r.loadedS) },
  { id: 'setup', header: 'Setup', numeric: true, cell: (r) => hours(r.setupS) },
  { id: 'run', header: 'Run', numeric: true, cell: (r) => hours(r.runS) },
  { id: 'free', header: 'Free', numeric: true, cell: (r) => hours(r.freeS) },
  {
    id: 'utilization',
    header: 'Utilization',
    numeric: true,
    cell: (r) =>
      r.utilizationPermille === null
        ? 'Closed'
        : `${formatNumber(r.utilizationPermille / 10, formats, { decimals: 1 })} %`,
  },
  { id: 'overload', header: 'Overload', numeric: true, cell: (r) => hours(r.overloadS) },
];

function productionWeek(timeZone: string, dayStart: string, week: string | undefined) {
  const start = Temporal.PlainTime.from(dayStart);
  const at = (date: Temporal.PlainDate) => resolveWallClock(timeZone, date, start);
  const now = Date.now();
  const today = Temporal.Instant.fromEpochMilliseconds(now)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
  const current = now < at(today) ? today.subtract({ days: 1 }) : today;
  const startOfWeek = (date: Temporal.PlainDate) => date.subtract({ days: date.dayOfWeek - 1 });
  const thisMonday = startOfWeek(current);
  const monday = week ? startOfWeek(Temporal.PlainDate.from(week)) : thisMonday;
  const next = monday.add({ weeks: 1 });
  return {
    monday,
    next,
    isCurrent: monday.equals(thisMonday),
    sunday: next.subtract({ days: 1 }),
    variables: { from: new Date(at(monday)).toISOString(), to: new Date(at(next)).toISOString() },
  };
}

const noJobs = new Set<string>();
export function PlantWorkload({
  cursor,
  week,
  onChange,
}: {
  cursor: string;
  week: string | undefined;
  onChange: (week?: string) => void;
}) {
  const clock = useQuery(WorkloadClock, { fetchPolicy: 'no-cache' });
  const calendar = clock.data?.planningWorkloadClock;
  const formats = usePresentation();
  const time = usePlantTime();
  const range = calendar && productionWeek(calendar.timeZone, calendar.productionDayStart, week);
  // An absent cursor stack means the whole plant. A page is always small
  // enough to offer individual machines even when its jobs exceed the limit.
  const [pages, setPages] = useState<string[]>();
  const [selected, setSelected] = useState('');
  const browse = (next?: string[]) => {
    setSelected('');
    setPages(next);
  };
  const list = useQuery(
    WorkloadMachines,
    pages
      ? {
          fetchPolicy: 'no-cache',
          variables: { after: pages.at(-1) ?? null },
        }
      : skipToken,
  );
  const machines = pages ? list.data?.coreEquipmentList : undefined;
  const ids = machines?.edges.map(({ node }) => node.id);
  const equipmentIds = selected ? [selected] : ids;
  const ready = range && (!pages || !!machines);
  const { data, error, loading, refetch } = useQuery(
    PlanningWorkload,
    ready
      ? {
          fetchPolicy: 'no-cache',
          context: { queryDeduplication: false },
          variables: { ...range.variables, equipmentIds: equipmentIds ?? null },
        }
      : skipToken,
  );
  const [refresh] = useState(frameRefresh);
  const connected = useBoardRefresh(
    cursor,
    ready ? noJobs : undefined,
    () => {
      void refresh(() => refetch()).catch(() => {
        /* PageFrame displays the error. */
      });
    },
    undefined,
    () => true,
  );
  const weekLabel =
    range &&
    `${time.formatDate(range.monday.toString())} to ${time.formatDate(range.sunday.toString())}`;
  const machineLabel = pages
    ? list.loading
      ? 'Loading machines…'
      : machines && `Machine page ${pages.length + 1}`
    : undefined;
  useEffect(() => {
    if (weekLabel) announce(weekLabel);
  }, [weekLabel]);
  useEffect(() => {
    if (machineLabel) announce(machineLabel);
  }, [machineLabel]);
  const wasConnected = useRef(connected);
  useEffect(() => {
    if (wasConnected.current !== connected)
      announce(connected ? 'Live updates resumed.' : 'Live updates paused. Reconnecting…');
    wasConnected.current = connected;
  }, [connected]);
  const rows = ready ? data?.planningWorkload : undefined;
  const limited = hasErrorCode(error, 'planning.workload_limit');
  let state: PageState = { status: 'ready' };
  if (clock.error)
    state = {
      status: 'error',
      title: 'Could not load working hours',
      error: clock.error,
      onRetry: () => clock.refetch(),
    };
  else if (clock.data && !calendar)
    state = {
      status: 'empty',
      title: 'No plant calendar',
      description: 'Confirm working hours on the plant planning board.',
    };
  else if (pages && list.error)
    state = {
      status: 'error',
      title: 'Could not load machines',
      error: list.error,
      onRetry: () => list.refetch(),
    };
  else if (ready && error)
    state = {
      status: 'error',
      title: limited ? 'Too much work to show in one week' : 'Could not load workload',
      error,
      ...(limited && {
        description: pages
          ? selected
            ? 'Choose another machine or week.'
            : 'Choose one machine or another week.'
          : 'Browse 25 machines at a time or choose another week.',
        ...(!pages && {
          action: (
            <Button variant="outline" onClick={() => browse([])}>
              Browse machines
            </Button>
          ),
        }),
      }),
      onRetry: () => refetch(),
    };
  else if (!rows) state = { status: 'loading' };
  else if (!rows.length)
    state = {
      status: 'empty',
      title: 'No plannable machines',
      description: 'Add a plannable machine in plant settings.',
    };
  return (
    <PageFrame
      title="Job orders"
      state={state}
      toolbar={
        range &&
        calendar && (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-2 items-center">
              <Button
                variant="outline"
                disabled={range.monday.year <= 2}
                onClick={() => onChange(range.monday.subtract({ weeks: 1 }).toString())}
              >
                Previous week
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  if (range.isCurrent && weekLabel) announce(weekLabel);
                  onChange();
                }}
              >
                This week
              </Button>
              <Button
                variant="outline"
                disabled={range.next.year >= 9999}
                onClick={() => onChange(range.next.toString())}
              >
                Next week
              </Button>
              <span>{weekLabel}</span>
            </div>
            {pages && (
              <div className="flex flex-wrap gap-2 items-end">
                <Button variant="outline" onClick={() => browse()}>
                  Whole plant
                </Button>
                <Button
                  variant="outline"
                  disabled={!pages.length || list.loading}
                  onClick={() => browse(pages.slice(0, -1))}
                >
                  Previous machines
                </Button>
                <Button
                  variant="outline"
                  disabled={
                    !machines?.pageInfo.hasNextPage || !machines.pageInfo.endCursor || list.loading
                  }
                  onClick={() => {
                    const cursor = machines?.pageInfo.endCursor;
                    if (cursor) browse([...pages, cursor]);
                  }}
                >
                  Next machines
                </Button>
                {machines && (
                  <SelectField
                    label="Machine"
                    value={selected}
                    onChange={(event) => setSelected(event.target.value)}
                    options={[
                      { value: '', label: 'All on this page' },
                      ...machines.edges.map(({ node }) => ({ value: node.id, label: node.code })),
                    ]}
                  />
                )}
                <span>{machineLabel}</span>
              </div>
            )}
            <p className="text-sm">
              Saved plan for{' '}
              {pages
                ? selected
                  ? 'the selected machine'
                  : 'this page of machines'
                : 'all plannable machines'}
              . Production days start at {time.formatTime(calendar.productionDayStart)} in{' '}
              {calendar.timeZone}. Draft moves and job filters are excluded.
              {!connected ? ' Live updates paused. Reconnecting…' : ''}
            </p>
          </div>
        )
      }
    >
      <DataTable
        label="Plant workload"
        scrollLabel="Plant workload, scroll horizontally"
        rows={rows ?? []}
        columns={columns(time, formats)}
        getRowId={(row) => `${row.equipmentId}:${row.label}`}
        loading={!rows}
        stale={loading && !!rows}
      />
    </PageFrame>
  );
}
