// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useParams } from '@tanstack/react-router';
import { cn } from 'cn';
import { Archive, CircleCheck, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { GroupColor } from '../../components/group-color/index.ts';
import { CoreEquipment, type Machine } from '../../equipment.graphql.ts';
import { colorText } from '../../equipment-group-facts.ts';
import { stripeColorOf } from '../../machine-facts.ts';
import { isMachineId, machinePageState } from '../../machine-states.tsx';
import {
  CalendarLink,
  type MachineCalendarsIndex,
  useMachineCalendars,
} from '../../use-machine-calendars.tsx';
import { usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import { MachineActions } from './machine-actions.tsx';
import { MachineJobsSection, MachineOperationsSection } from './machine-relations.tsx';

/** A term, its value and the note under the value that names its rule (MA3). */
function Definition({
  term,
  value,
  note,
  mono = false,
}: {
  readonly term: string;
  readonly value: ReactNode;
  readonly note?: ReactNode;
  readonly mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold text-muted-foreground">{term}</dt>
      <dd className="flex flex-col gap-0.5">
        <span className={cn('text-sm', mono && 'font-mono')}>{value}</span>
        {note !== undefined && <span className="text-xs text-muted-foreground">{note}</span>}
      </dd>
    </div>
  );
}

/** The Machine section (MA3): the facts with the rule behind each. */
function MachineSection({
  calendars,
  machine,
}: {
  calendars: MachineCalendarsIndex | undefined;
  readonly machine: Machine;
}) {
  const { plant } = useShell();
  const calendar = calendars?.assigned(machine.calendarId);
  return (
    <PageSection title="Machine">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Definition term="Code" value={machine.code} mono />
        <Definition term="Name" value={machine.name} />
        <Definition
          term="Equipment group"
          value={
            machine.group === null ? (
              <span className="text-muted-foreground">Not shown</span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <GroupColor color={machine.group.color} shape="dot" />
                <Link
                  to={
                    coreLinks.settings.equipmentGroups.group({ plant, groupId: machine.groupId })
                      .href
                  }
                  className="text-link underline underline-offset-2 hover:no-underline"
                >
                  {machine.group.name}
                </Link>
              </span>
            )
          }
          note="Its row band on the board."
        />
        <Definition
          term="Plannable"
          value={
            machine.isPlannable ? (
              <StatusBadge tone="success" icon={CircleCheck}>
                Yes
              </StatusBadge>
            ) : (
              <StatusBadge tone="neutral">No</StatusBadge>
            )
          }
          note={
            machine.isPlannable
              ? 'Appears on the board and the Gantt; autoplan places job orders on it.'
              : 'Not on the board; autoplan places nothing on it.'
          }
        />
        {calendars && (
          <Definition
            term="Calendar"
            value={<CalendarLink calendar={calendar} />}
            note={
              !calendar
                ? 'No working hours are assigned.'
                : machine.calendarId === null
                  ? 'The plant calendar by default.'
                  : 'Assigned directly to this machine.'
            }
          />
        )}
        <Definition
          term="Color stripe"
          value={
            <span className="inline-flex items-center gap-2">
              <GroupColor color={stripeColorOf(machine)} shape="stripe" />
              {machine.color === null
                ? `From the group${machine.group === null ? '' : `, ${colorText(machine.group.color)}`}`
                : `${colorText(machine.color)}, its own`}
            </span>
          }
          note="The 6 px stripe before the machine name on the board."
        />
      </dl>
    </PageSection>
  );
}

export function MachineScreen() {
  const { plant } = useShell();
  const { equipmentId = '' } = useParams({ strict: false });
  const valid = isMachineId(equipmentId);
  const { data, error, refetch } = useQuery(CoreEquipment, {
    variables: { id: equipmentId },
    skip: !valid,
    // Calendar assignments can change outside this tab.
    fetchPolicy: 'cache-and-network',
  });

  const places = usePlaces();
  const viewer = useViewer();
  const {
    calendars,
    loading,
    error: calendarError,
    refetch: retryCalendars,
  } = useMachineCalendars(viewer);
  // An old link by the machine's code names no machine.
  const machine = !valid ? null : error || data === undefined ? undefined : data.coreEquipment;
  const back = coreLinks.settings.machines({ plant }).href;
  const state = machinePageState({
    plant,
    plantName: places.plant?.name ?? 'the plant',
    machine,
    restLoaded: !loading && !calendarError && viewer.loaded,
    error: error ?? viewer.error ?? calendarError,
    retry: () =>
      Promise.all([
        error === undefined ? undefined : refetch(),
        viewer.error === undefined ? undefined : viewer.retry(),
        calendarError ? retryCalendars() : undefined,
      ]),
  });
  const editable = machine && machine.archivedAt === null && viewer.can('core.equipment:update');
  return (
    <PageFrame
      title={machine ? `Machine ${machine.code}` : 'Machine'}
      crumbs={[{ label: 'Machines', href: back }]}
      meta={
        machine ? (
          <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <GroupColor color={stripeColorOf(machine)} shape="stripe" />
            {machine.group === null ? machine.name : `${machine.name}, ${machine.group.name}`}
          </span>
        ) : undefined
      }
      actions={
        machine ? (
          <>
            {editable && (
              <Link
                to={
                  coreLinks.settings.machines.machine.edit({ plant, equipmentId: machine.id }).href
                }
                className={buttonVariants({ variant: 'outline' })}
              >
                <Pencil aria-hidden />
                Edit machine
              </Link>
            )}
            <MachineActions machine={machine} />
          </>
        ) : undefined
      }
      state={state}
    >
      {state.status === 'ready' && machine && (
        <>
          {machine.archivedAt !== null && (
            <p>
              <StatusBadge tone="neutral" icon={Archive}>
                Archived
              </StatusBadge>
            </p>
          )}
          <MachineSection calendars={calendars} machine={machine} />
          {viewer.can('core.routing:read') && viewer.can('core.article:read') && (
            <MachineOperationsSection key={machine.id + machine.version} machine={machine} />
          )}
          {viewer.can('planning.productionOrder:read') && (
            <MachineJobsSection
              key={machine.id}
              machine={machine}
              timeZone={calendars?.timeZone}
              canOpenBoard={!!calendars?.assigned(null) && viewer.can('core.equipmentGroup:read')}
            />
          )}
        </>
      )}
    </PageFrame>
  );
}
