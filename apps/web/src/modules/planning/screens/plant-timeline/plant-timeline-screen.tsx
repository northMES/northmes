// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { useShell } from '@northmes/web-sdk';
import { useSearch } from '@tanstack/react-router';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Temporal } from 'temporal-polyfill';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import { PlantFieldsProvider } from '../../board-fields-store.ts';
import { boardRefresh, frameRefresh } from '../../board-refresh.ts';
import { FirstCalendar } from '../../first-calendar.graphql.ts';
import { ganttSearch } from '../../gantt-search.ts';
import { GanttSourceProvider } from '../../gantt-source-context.ts';
import { PlantDraft } from '../../plant-draft.tsx';
import { plantTimeline } from '../../plant-timeline.ts';
import { TimelineFrame, type TimelineFrameQuery } from '../../timeline-frame.graphql.ts';
import { TimelinePlacements } from '../../timeline-placements.graphql.ts';
import { BoardChangeProvider, readChanges } from '../../use-board-refresh.ts';
import { BoardScreen } from '../board/index.ts';
import { GanttScreen } from '../gantt/index.ts';
import { JobOrdersScreen } from '../job-orders/index.ts';

function ConfirmCalendar({
  clock,
  reload,
}: {
  readonly clock: TimelineFrameQuery['corePlantClock'];
  readonly reload: () => Promise<unknown>;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [save, { loading, error }] = useMutation(FirstCalendar);
  const [message, setMessage] = useState('');
  const validation = error?.message ?? message;
  useEffect(() => {
    if (validation) announce(validation);
  }, [validation]);
  const today = clock && Temporal.Now.plainDateISO(clock.timeZone);
  async function submit(form: FormData) {
    const start = String(form.get('start'));
    const end = String(form.get('end'));
    const effectiveFrom = String(form.get('effectiveFrom'));
    const weekdays = form.getAll('weekday').map(Number);
    if (!weekdays.length || start === end) {
      setMessage('Choose working days and different start and end times.');
      return;
    }
    setMessage('');
    try {
      await save({
        variables: {
          input: {
            id,
            ...(!clock && {
              timeZone: String(form.get('timeZone')).trim(),
              productionDayStart: String(form.get('productionDayStart')).trim(),
            }),
            effectiveFrom,
            weeksJson: JSON.stringify([
              weekdays.map((isoWeekday) => ({ isoWeekday, start, end, breaks: [] })),
            ]),
          },
        },
      });
      await reload();
    } catch {
      setMessage('Check the plant clock and shift times, then try again.');
    }
  }
  return (
    <PageFrame title="Confirm plant working hours">
      <form
        className="grid max-w-xl gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(new FormData(event.currentTarget));
        }}
      >
        <p>
          Check the proposed shift before saving. Machines use this calendar unless they have their
          own.
        </p>
        {clock ? (
          <p>
            The production day starts at {clock.productionDayStart} in {clock.timeZone}.
          </p>
        ) : (
          <>
            <p>The plant time zone and production day start become fixed when you save.</p>
            <TextField
              name="timeZone"
              label="Time zone"
              hint="Use an IANA name, such as Europe/Stockholm."
              required
            />
            <TextField
              name="productionDayStart"
              label="Production day start"
              hint="Use local time (HH:mm)."
              required
            />
          </>
        )}
        <TextField
          name="effectiveFrom"
          label="First Monday"
          hint="Use YYYY-MM-DD."
          defaultValue={today ? today.subtract({ days: today.dayOfWeek - 1 }).toString() : ''}
          required
        />
        <fieldset>
          <legend className="text-sm font-medium">Working days</legend>
          <div className="flex flex-wrap gap-3">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => (
              <label
                key={day}
                htmlFor={`weekday-${day}`}
                className="flex min-h-(--nm-target-min) items-center gap-1"
              >
                <Checkbox
                  id={`weekday-${day}`}
                  name="weekday"
                  value={String(i + 1)}
                  defaultChecked={i < 5}
                />
                {day}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="start" label="Shift start" defaultValue="06:00" required />
          <TextField name="end" label="Shift end" defaultValue="15:00" required />
        </div>
        <p className="text-sm">
          This shift has no breaks. A shift that ends earlier than it starts runs overnight. Once
          the pattern takes effect, corrections require a new version.
        </p>
        {validation && <p>{validation}</p>}
        <Button type="submit" loading={loading}>
          Save plant calendar
        </Button>
      </form>
    </PageFrame>
  );
}

function PlantTimeline({ children }: { readonly children: ReactNode }) {
  const { plant } = useShell();
  const client = useApolloClient();
  const {
    data: current,
    previousData,
    loading,
    error,
    refetch,
  } = useQuery(TimelineFrame, { fetchPolicy: 'no-cache', context: { queryDeduplication: false } });
  const data = current ?? previousData;
  const [revision, setRevision] = useState(0);
  const [refreshFrame] = useState(frameRefresh);
  const reload = useMemo(() => () => refreshFrame(() => refetch()), [refreshFrame, refetch]);
  const timeline = useMemo(() => {
    if (!data) return;
    async function readOrder(orderId: string) {
      const jobs = [];
      let after: string | null = null;
      const seen = new Set<string>();
      const readPage = (after: string | null) =>
        client.query({
          query: TimelinePlacements,
          variables: { orderId, after },
          context: { queryDeduplication: false },
          fetchPolicy: 'no-cache',
        });
      for (;;) {
        const result = await readPage(after);
        if (!result.data) throw new Error('Missing order placements.');
        const { edges, pageInfo } = result.data.planningJobOrders;
        jobs.push(...edges.map(({ node }) => node));
        if (!pageInfo.hasNextPage) return jobs;
        after = pageInfo.endCursor;
        if (!after || seen.has(after) || !edges.length || jobs.length >= 5000)
          throw new Error('Invalid placement page.');
        seen.add(after);
      }
    }
    const source = plantTimeline(client, plant, data, readOrder, () => setRevision((n) => n + 1));
    const changes = boardRefresh(
      data.planningBoardChanges.cursor,
      (after) => readChanges(client, after),
      (ids) => {
        source.invalidate(ids);
        if (!ids) {
          // A reconnect can cross a calendar, permission or planning rule change.
          // Even an identical frame needs fresh order and machine reads.
          return reload().then(
            () => setRevision((n) => n + 1),
            () => {
              /* useQuery renders the retry state. */
            },
          );
        }
        setRevision((n) => n + 1);
      },
      source.boardRange,
    );
    const { boardBlockFields: block, boardHoverFields: hover } = data.planningTimelineSettings;
    return { source, changes, fields: { block, hover } };
  }, [client, plant, data, reload]);
  const source = useMemo(() => timeline && { ...timeline.source, revision }, [timeline, revision]);
  if (error)
    return (
      <PageFrame
        title="Plant plan"
        state={{
          status: 'error',
          title: 'Could not load plant settings',
          error,
          onRetry: reload,
        }}
      >
        {null}
      </PageFrame>
    );
  if (!data || !source || !timeline)
    return (
      <PageFrame title="Plant plan" state={{ status: 'loading' }}>
        {null}
      </PageFrame>
    );
  if (!data.coreCalendars.length) {
    return data.coreViewer.plantPermissions.includes('core.calendar:manage') ? (
      <ConfirmCalendar clock={data.corePlantClock} reload={reload} />
    ) : (
      <PageFrame title="Plant calendar required">
        <p>Ask a plant administrator to confirm the plant time zone and working hours.</p>
      </PageFrame>
    );
  }
  return (
    <BoardChangeProvider value={timeline.changes}>
      <PlantDraft
        refreshingFrame={loading}
        initialCursor={data.planningBoardChanges.cursor}
        permissions={data.coreViewer.plantPermissions}
        loadedJobIds={source.loadedJobIds}
        reservations={source.reservations}
        isPartial={source.isPartial}
        refresh={timeline.changes.refresh}
      >
        <PlantFieldsProvider value={timeline.fields}>
          <GanttSourceProvider value={source}>{children}</GanttSourceProvider>
        </PlantFieldsProvider>
      </PlantDraft>
    </BoardChangeProvider>
  );
}

export function PlantTimelineScreen({ children }: { readonly children: ReactNode }) {
  const { plant } = useShell();
  const { source } = ganttSearch(useSearch({ strict: false }));
  return source === 'plant' ? <PlantTimeline key={plant}>{children}</PlantTimeline> : children;
}

export function BoardRouteScreen() {
  const search = useSearch({ strict: false });
  if (search.view === 'table') return <JobOrdersScreen />;
  return (
    <PlantTimelineScreen>
      <BoardScreen />
    </PlantTimelineScreen>
  );
}
export function GanttRouteScreen() {
  return (
    <PlantTimelineScreen>
      <GanttScreen />
    </PlantTimelineScreen>
  );
}
