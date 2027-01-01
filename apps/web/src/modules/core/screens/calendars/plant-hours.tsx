// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { type CalendarShift, calendarWeeks, coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { plantSettingsForbiddenState } from '../../plant-settings-states.ts';
import { MachineCalendar } from './machine-calendar.tsx';
import { type VersionDraft, VersionEditor, weekdays } from './version-editor.tsx';
import { WorkingHours, type WorkingHoursQuery } from './working-hours.graphql.ts';

type Calendar = WorkingHoursQuery['coreCalendars'][number];

function readWeeks(text: string) {
  try {
    return calendarWeeks.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function Pattern({
  version,
  calendar,
  edit,
}: {
  version: Calendar['versions'][number];
  calendar: Calendar;
  edit: ((draft: VersionDraft) => void) | undefined;
}) {
  const weeks = readWeeks(version.weeksJson);
  const start = (update: boolean, pattern: CalendarShift[][]) =>
    edit?.({
      calendarId: calendar.id,
      name: calendar.name,
      weeks: pattern,
      weekRule: version.weekRule,
      ...(update
        ? { id: version.id, expectedVersion: version.version, effectiveFrom: version.effectiveFrom }
        : { id: crypto.randomUUID(), effectiveFrom: '' }),
    });
  return (
    <section
      aria-label={`From ${version.effectiveFrom}`}
      className="grid gap-2 rounded-md border p-4"
    >
      <h3 className="font-semibold">
        From {version.effectiveFrom}, {version.frozen ? 'frozen' : 'scheduled'}
      </h3>
      {!weeks ? (
        <p>Could not read the shift pattern.</p>
      ) : (
        <>
          {weeks.map((shifts, index) => (
            <div key={`${version.id}-${index}`}>
              <p className="font-medium">
                {version.weekRule === 'isoParity'
                  ? index === 0
                    ? 'Odd ISO weeks'
                    : 'Even ISO weeks'
                  : `Week ${index + 1} of ${weeks.length}`}
              </p>
              {!shifts.length && <p>No shifts</p>}
              {shifts.map((shift, i) => (
                <p key={`${shift.isoWeekday}-${i}`} className="text-sm">
                  {weekdays[shift.isoWeekday - 1]} {shift.label} {shift.start} to {shift.end}
                  {shift.end < shift.start ? ' next day' : ''}
                  {shift.breaks.map((b) => ` · Break ${b.start} to ${b.end}`).join('')}
                </p>
              ))}
            </div>
          ))}
          {edit && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => start(false, weeks)}>
                New version
              </Button>
              {!version.frozen && (
                <Button variant="outline" onClick={() => start(true, weeks)}>
                  Edit version
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function PlantHours({ calendarId }: { calendarId?: string | undefined }) {
  const { plant } = useShell();
  const { data, error, refetch } = useQuery(WorkingHours, { fetchPolicy: 'no-cache' });
  const [draft, setDraft] = useState<VersionDraft>();
  const [refreshAfterSave, setRefreshAfterSave] = useState(false);
  const canEdit = data?.coreViewer.plantPermissions.includes('core.calendar:manage');
  const first = data?.coreCalendars.find((c) => c.isDefault);
  const selected =
    data?.coreCalendars.find((c) => c.id === calendarId) ??
    data?.coreCalendars.find((c) => c.name === calendarId);
  const back = coreLinks.settings.calendars({ plant }, { source: 'plant', view: 'hours' }).href;
  return (
    <PageFrame
      title="Plant working hours"
      crumbs={calendarId && !draft ? [{ label: 'Calendars', href: back }] : []}
      actions={
        data &&
        !draft &&
        !error && (
          <Link
            className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center text-link underline"
            to={coreLinks.settings.calendars({ plant }, { source: 'plant' }).href}
          >
            Plant exceptions
          </Link>
        )
      }
      state={
        isForbidden(error)
          ? plantSettingsForbiddenState('calendars')
          : error
            ? {
                status: 'error',
                title: refreshAfterSave
                  ? 'Working hours saved, but the list could not refresh'
                  : 'Could not load working hours',
                error,
                onRetry: async () => {
                  await refetch();
                  setRefreshAfterSave(false);
                },
              }
            : !data
              ? { status: 'loading' }
              : calendarId && !selected
                ? {
                    status: 'empty',
                    title: 'This calendar does not exist or you cannot see it',
                    description: 'Open Calendars to see the working hours for this plant.',
                    action: (
                      <Link
                        className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center text-link underline"
                        to={back}
                      >
                        Back to Calendars
                      </Link>
                    ),
                  }
                : { status: 'ready' }
      }
    >
      {!data && <p>Loading working hours…</p>}
      {data &&
        !error &&
        (draft && canEdit ? (
          <VersionEditor
            draft={draft}
            first={!first && !data.corePlantClock}
            cancel={() => setDraft(undefined)}
            saved={async () => {
              announce('Working hours saved.');
              setRefreshAfterSave(true);
              try {
                await refetch();
                setRefreshAfterSave(false);
              } catch {
                // PageFrame shows the query error and retries only the read.
              } finally {
                setDraft(undefined);
              }
            }}
          />
        ) : (
          <div className="grid max-w-4xl gap-5">
            {first ? (
              <p>
                {first.timeZone}. The production day starts at {first.productionDayStart}. To change
                frozen hours, create a future version.
              </p>
            ) : data.corePlantClock ? (
              <p>
                No working hours yet. The production day starts at{' '}
                {data.corePlantClock.productionDayStart} in {data.corePlantClock.timeZone}.
              </p>
            ) : (
              <p>
                No working hours yet. The first calendar sets the plant clock and default shifts.
              </p>
            )}
            {canEdit && !selected && (
              <Button
                className="justify-self-start"
                onClick={() =>
                  setDraft({
                    name: '',
                    id: crypto.randomUUID(),
                    effectiveFrom: '',
                    weekRule: 'anchored',
                    weeks: [[{ isoWeekday: 1, start: '', end: '', breaks: [] }]],
                  })
                }
              >
                New calendar
              </Button>
            )}
            {first && data.coreViewer.plantPermissions.includes('core.equipment:read') && (
              <MachineCalendar
                calendars={data.coreCalendars}
                canAssign={data.coreViewer.plantPermissions.includes('core.equipment:update')}
              />
            )}
            {(selected ? [selected] : data.coreCalendars).map((calendar) => (
              <section key={calendar.id} className="grid gap-3">
                <h2 className="text-lg font-semibold">
                  {calendar.name}
                  {calendar.isDefault ? ' (plant default)' : ''}
                </h2>
                {calendar.versions.map((version) => (
                  <Pattern
                    key={version.id}
                    calendar={calendar}
                    version={version}
                    edit={canEdit ? setDraft : undefined}
                  />
                ))}
              </section>
            ))}
          </div>
        ))}
    </PageFrame>
  );
}
