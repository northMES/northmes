// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { createCalendarDeviation } from '@northmes/core-contracts';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '../../../../ui/components/confirm-dialog/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { Input } from '../../../../ui/primitives/input.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/primitives/table.tsx';
import { plantSettingsForbiddenState } from '../../plant-settings-states.ts';
import { usePlantMachines } from '../../use-machines.ts';
import {
  CoreCalendarDeviations,
  type CoreCalendarDeviationsQuery,
} from './calendar-deviations.graphql.ts';
import { CoreCreateCalendarDeviation } from './create-calendar-deviation.graphql.ts';
import { CoreDeleteCalendarDeviation } from './delete-calendar-deviation.graphql.ts';

export function PlantExceptions() {
  const { data, error, refetch } = useQuery(CoreCalendarDeviations, { fetchPolicy: 'no-cache' });
  let state: PageState = { status: 'ready' };
  if (isForbidden(error)) state = plantSettingsForbiddenState('calendars');
  else if (error)
    state = {
      status: 'error',
      title: 'Could not load calendar exceptions',
      error,
      onRetry: () => refetch(),
    };
  else if (!data) state = { status: 'loading' };
  else if (!data.coreCalendars.length)
    state = {
      status: 'empty',
      title: 'No plant calendar yet',
      description:
        'Confirm the plant working hours on the planning board before adding exceptions.',
    };
  return (
    <PageFrame title="Plant exceptions" state={state}>
      {state.status === 'loading' && <p>Loading plant exceptions…</p>}
      {data && !error && <Exceptions data={data} refresh={() => refetch()} />}
    </PageFrame>
  );
}

function Exceptions({
  data,
  refresh,
}: {
  readonly data: CoreCalendarDeviationsQuery;
  readonly refresh: () => Promise<unknown>;
}) {
  const { machines, settled } = usePlantMachines();
  const canManage = data.coreViewer.plantPermissions.includes('core.calendar:manage');
  const zone = data.coreCalendars.find((row) => row.isDefault)?.timeZone;
  const [create] = useMutation(CoreCreateCalendarDeviation);
  const [remove] = useMutation(CoreDeleteCalendarDeviation);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const names = new Map(
    machines?.map((machine) => [machine.id, `${machine.code}, ${machine.name}`]),
  );
  const rows = data.coreCalendarDeviations;

  function scopeLabel(ids: readonly string[]) {
    return ids.length ? ids.map((id) => names.get(id) ?? id).join('; ') : 'Whole plant';
  }

  function showFailure(message: string) {
    setFailure(message);
    announce(message);
  }

  async function add(form: HTMLFormElement) {
    if (busy) return;
    const values = new FormData(form);
    const startsLocal = String(values.get('start'));
    const endsLocal = String(values.get('end'));
    const reason = String(values.get('reason')).trim();
    const kind = values.get('kind');
    const machine = values.get('machine');
    if (!startsLocal || !endsLocal) return showFailure('Enter the start and end in plant time.');
    if (endsLocal <= startsLocal) return showFailure('End must be later than start.');
    if (!reason) return showFailure('Enter a reason for the exception.');
    if (typeof machine !== 'string' || (machine !== 'all' && !names.has(machine)))
      return showFailure('Select a machine or the whole plant.');
    const input = createCalendarDeviation.input.safeParse({
      startsLocal,
      endsLocal,
      reason,
      kind,
      equipmentIds: machine === 'all' ? [] : [machine],
    });
    if (!input.success) return showFailure('Check the exception kind, machine and local dates.');
    setBusy(true);
    setFailure('');
    try {
      await create({ variables: { input: input.data } });
      form.reset();
      announce('Calendar exception added.');
      await refresh();
    } catch (error) {
      showFailure(
        hasErrorCode(error, 'core.calendar_deviation_limit')
          ? 'This plant has 500 exceptions. Remove an old exception before adding another.'
          : 'Could not confirm the exception. Check the times and reload the list before trying again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-5">
      <p className="text-sm">
        Times are local to the plant ({zone}). A machine exception overrides the whole plant. At the
        same scope, a closure takes priority over overtime.
      </p>
      {canManage && (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void add(event.currentTarget);
          }}
        >
          <fieldset disabled={busy || !settled} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Add a closure or overtime</legend>
            <Field>
              <FieldLabel htmlFor="exception-kind">Kind</FieldLabel>
              <NativeSelect id="exception-kind" name="kind" className="w-full">
                <NativeSelectOption value="nonWorking">Closure</NativeSelectOption>
                <NativeSelectOption value="overtime">Overtime</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="exception-machine">Machine</FieldLabel>
              <NativeSelect
                id="exception-machine"
                name="machine"
                className="w-full"
                required
                defaultValue=""
              >
                <NativeSelectOption value="" disabled>
                  Choose where to apply
                </NativeSelectOption>
                <NativeSelectOption value="all">Whole plant</NativeSelectOption>
                {Array.from(names, ([id, label]) => (
                  <NativeSelectOption key={id} value={id}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="exception-start">Start in plant time</FieldLabel>
              <Input id="exception-start" name="start" type="datetime-local" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="exception-end">End in plant time</FieldLabel>
              <Input id="exception-end" name="end" type="datetime-local" required />
            </Field>
            <TextField name="reason" label="Reason" required maxLength={500} />
            <Button className="self-end justify-self-start" loading={busy} type="submit">
              Add exception
            </Button>
          </fieldset>
          {settled && !machines && (
            <p>Machine names are unavailable. Only whole-plant exceptions can be added.</p>
          )}
          {failure && <p>{failure}</p>}
        </form>
      )}
      <section className="grid min-w-0 gap-2">
        <h2 className="font-semibold" tabIndex={-1} ref={title}>
          Saved exceptions
        </h2>
        {!rows.length ? (
          <p>No calendar exceptions yet.</p>
        ) : (
          <Table>
            <TableCaption className="sr-only">Calendar exceptions in plant time</TableCaption>
            <TableHeader>
              <TableRow>
                {['Kind', 'Applies to', 'Start', 'End', 'Reason'].map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
                {canManage && <TableHead>Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.kind === 'overtime' ? 'Overtime' : 'Closure'}</TableCell>
                  <TableCell>{scopeLabel(row.equipmentIds)}</TableCell>
                  <TableCell>{row.startsLocal.replace('T', ' ')}</TableCell>
                  <TableCell>{row.endsLocal.replace('T', ' ')}</TableCell>
                  <TableCell className="whitespace-normal">{row.reason}</TableCell>
                  {canManage && (
                    <TableCell>
                      <ConfirmDialog
                        trigger={
                          <Button
                            variant="outline"
                            disabled={busy}
                            aria-label={`Remove ${row.reason}`}
                          >
                            Remove
                          </Button>
                        }
                        title="Remove calendar exception?"
                        description={`Remove ${row.reason} from ${row.startsLocal.replace('T', ' ')} to ${row.endsLocal.replace('T', ' ')}? Applies to: ${scopeLabel(row.equipmentIds)}. This changes available working time.`}
                        destructive
                        confirmLabel="Remove exception"
                        focusAfterConfirm={() => title.current}
                        onConfirm={async () => {
                          try {
                            await remove({ variables: { input: { id: row.id } } });
                            await refresh();
                            announce('Calendar exception removed.');
                          } catch {
                            throw new Error(
                              'Could not confirm removal. Reload the list before trying again.',
                            );
                          }
                        }}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
