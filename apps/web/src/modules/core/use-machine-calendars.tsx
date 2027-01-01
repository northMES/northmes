// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { MachineCalendars, type MachineCalendarsQuery } from './machine-calendars.graphql.ts';
import type { Viewer } from './use-viewer.ts';

type Calendar = MachineCalendarsQuery['coreCalendars'][number];

export function useMachineCalendars(viewer: Viewer) {
  const enabled = viewer.can('core.calendar:read') && viewer.can('core.equipment:read');
  const { data, loading, error, refetch } = useQuery(MachineCalendars, {
    skip: !enabled,
    fetchPolicy: 'network-only',
  });
  const calendars = useMemo(() => {
    if (!enabled || !data || error) return undefined;
    const byId = new Map(data.coreCalendars.map((c) => [c.id, c]));
    const uniqueNames = new Map<string, string | undefined>();
    for (const { id, name } of data.coreCalendars) {
      uniqueNames.set(name, uniqueNames.has(name) ? undefined : id);
    }
    const inherited = data.coreCalendars.find((c) => c.isDefault);
    return {
      timeZone: data.corePlantClock?.timeZone ?? inherited?.timeZone,
      byId,
      uniqueNames,
      assigned: (id: string | null) => (id === null ? inherited : byId.get(id)),
    };
  }, [enabled, data, error]);
  return { calendars, loading, error, refetch };
}

export type MachineCalendarsIndex = NonNullable<
  ReturnType<typeof useMachineCalendars>['calendars']
>;

export function CalendarLink({ calendar }: { calendar: Calendar | undefined }) {
  const { plant } = useShell();
  if (!calendar) return <span className="text-muted-foreground">None</span>;
  return (
    <Link
      className="inline-flex min-h-(--nm-target-min) items-center font-mono text-link underline underline-offset-2 hover:no-underline"
      to={
        coreLinks.settings.calendars.calendar(
          { plant, calendarId: calendar.id },
          { source: 'plant' },
        ).href
      }
    >
      {calendar.name}
    </Link>
  );
}
