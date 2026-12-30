// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { setEquipmentCalendar } from '@northmes/core-contracts';
import { useEffect, useState } from 'react';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { useEveryPage } from '../../master-data/use-every-page.ts';
import { AssignCalendar } from './assign-calendar.graphql.ts';
import { CalendarMachines } from './calendar-machines.graphql.ts';
import type { WorkingHoursQuery } from './working-hours.graphql.ts';

interface Props {
  calendars: WorkingHoursQuery['coreCalendars'];
  canAssign: boolean;
}

export function MachineCalendar(props: Props) {
  const [revision, setRevision] = useState(0);
  const [id, setId] = useState('');
  return (
    <Assignment
      key={revision}
      {...props}
      id={id}
      setId={setId}
      reload={() => setRevision(revision + 1)}
    />
  );
}

function MachineStatus({ children }: { children: string }) {
  useEffect(() => announce(children), [children]);
  return <p>{children}</p>;
}

function Assignment({
  calendars,
  canAssign,
  id,
  setId,
  reload,
}: Props & { id: string; setId: (id: string) => void; reload: () => void }) {
  const { data, error, loading, pageError } = useEveryPage(
    CalendarMachines,
    'coreEquipmentList',
    {},
    'cache-and-network',
  );
  const [assign] = useMutation(AssignCalendar);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const machines = data?.coreEquipmentList;
  if (error || pageError)
    return (
      <MachineStatus>Could not load machine calendars. Reload the page to try again.</MachineStatus>
    );
  if (!machines || machines.pageInfo.hasNextPage || loading)
    return <MachineStatus>Loading machines…</MachineStatus>;
  if (!machines.edges.length)
    return <MachineStatus>Add a machine to assign a different calendar.</MachineStatus>;
  const machine = machines.edges.find(({ node }) => node.id === id)?.node;
  const defaultLabel = `Plant default (${calendars.find((c) => c.isDefault)?.name})`;
  const current = machine?.calendarId
    ? calendars.find((c) => c.id === machine.calendarId)?.name
    : defaultLabel;
  function showFailure(message: string) {
    setFailure(message);
    announce(message);
  }
  async function save(form: HTMLFormElement) {
    if (busy || !machine || !canAssign || !current) return;
    const calendarId = String(new FormData(form).get('calendar'));
    const input = setEquipmentCalendar.input.safeParse({
      id,
      expectedVersion: machine.version,
      ...(calendarId && { calendarId }),
    });
    if (!input.success) return showFailure('Choose a machine and calendar.');
    setBusy(true);
    setFailure('');
    try {
      await assign({ variables: { input: input.data } });
      announce('Machine calendar saved.');
      reload();
    } catch {
      showFailure(
        'Could not save this assignment. Reload the page to check the latest machine settings.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save(event.currentTarget);
      }}
    >
      <fieldset disabled={busy} className="grid gap-3">
        <legend className="mb-2 font-semibold">Machine calendar</legend>
        <Field>
          <FieldLabel htmlFor="hours-machine">Machine</FieldLabel>
          <NativeSelect
            id="hours-machine"
            value={id}
            onChange={(event) => {
              setId(event.target.value);
              setFailure('');
            }}
          >
            <NativeSelectOption value="">Choose a machine</NativeSelectOption>
            {machines.edges.map(({ node }) => (
              <NativeSelectOption key={node.id} value={node.id}>
                {node.code}, {node.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {machine && (
          <MachineStatus
            key={id}
          >{`Current calendar: ${current ?? 'Unavailable. Reload the page.'}`}</MachineStatus>
        )}
        {machine && canAssign && current && (
          <>
            <Field>
              <FieldLabel htmlFor="hours-calendar">Assigned calendar</FieldLabel>
              <NativeSelect
                key={`${id}-${machine.version}`}
                id="hours-calendar"
                name="calendar"
                defaultValue={machine.calendarId ?? ''}
              >
                <NativeSelectOption value="">{defaultLabel}</NativeSelectOption>
                {calendars
                  .filter((c) => !c.isDefault)
                  .map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </Field>
            <Button className="justify-self-start" loading={busy} type="submit">
              Save assignment
            </Button>
          </>
        )}
        {failure && <p>{failure}</p>}
      </fieldset>
    </form>
  );
}
