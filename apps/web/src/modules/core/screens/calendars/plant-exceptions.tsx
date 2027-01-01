// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import {
  coreLinks,
  createCalendarDeviation,
  deleteCalendarDeviation,
} from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '../../../../ui/components/confirm-dialog/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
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
import { ExceptionMachines } from './exception-machines.tsx';

export function PlantExceptions() {
  const { plant } = useShell();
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
      description: 'Set the plant working hours before adding exceptions.',
    };
  return (
    <PageFrame
      title="Plant exceptions"
      state={state}
      actions={
        data &&
        !error && (
          <Link
            className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center text-link underline"
            to={coreLinks.settings.calendars({ plant }, { source: 'plant', view: 'hours' }).href}
          >
            Plant working hours
          </Link>
        )
      }
    >
      {state.status === 'loading' && <p>Loading plant exceptions…</p>}
      {data && !error && <Exceptions key={plant} initial={data} />}
    </PageFrame>
  );
}

type Change = { action: 'Added' | 'Removed'; id: string };

function Exceptions({ initial }: { readonly initial: CoreCalendarDeviationsQuery }) {
  const client = useApolloClient();
  const [data, setData] = useState(initial);
  const [pending, setPending] = useState<{ change: Change; message: string }>();
  const [addedId, setAddedId] = useState<string>();
  const writing = useRef(false);
  const { machines, settled } = usePlantMachines();
  const canManage = data.coreViewer.plantPermissions.includes('core.calendar:manage');
  const zone = data.coreCalendars.find((row) => row.isDefault)?.timeZone;
  const [create] = useMutation(CoreCreateCalendarDeviation);
  const [remove] = useMutation(CoreDeleteCalendarDeviation);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [selection, setSelection] = useState<readonly string[]>(['']);
  const title = useRef<HTMLHeadingElement>(null);
  const names = new Map(
    machines?.map((machine) => [machine.id.toLowerCase(), `${machine.code}, ${machine.name}`]),
  );
  const rows = data.coreCalendarDeviations;
  const [copy, setCopy] = useState<(typeof rows)[number]>();
  const [originalId, setOriginalId] = useState<string>();
  const focusCopy = useRef(false);

  // Keep the confirmed write separate from the read, including when a replica
  // still returns the previous list. Only a current list may enable more writes.
  async function refresh(change: Change) {
    function showPending(message: string) {
      setPending({ change, message });
      announce(message);
    }
    setBusy(true);
    showPending('Refreshing the list…');
    try {
      const result = await client.query({ query: CoreCalendarDeviations, fetchPolicy: 'no-cache' });
      const next = result.data;
      if (!next) throw new Error();
      const listed = next.coreCalendarDeviations.some((row) => row.id === change.id);
      if (listed !== (change.action === 'Added')) {
        showPending(
          listed
            ? 'The list is out of date. Refresh it before making another change.'
            : 'Retry the refresh. If the new exception is still missing, someone may have removed it. Reload the page and check the saved exceptions before making another change.',
        );
        return;
      }
      setData(next);
      setPending(undefined);
      announce('Calendar exceptions refreshed.');
    } catch {
      showPending('Could not refresh the list. Retry the list refresh.');
    } finally {
      setBusy(false);
      writing.current = false;
      title.current?.focus();
    }
  }

  function canCopy(ids: readonly string[]) {
    const distinct = new Set(ids.map((id) => id.toLowerCase()));
    return (
      ids.length <= 100 &&
      distinct.size === ids.length &&
      [...distinct].every((id) => names.has(id))
    );
  }

  function resetDraft(row?: (typeof rows)[number]) {
    focusCopy.current = !!row;
    setFailure('');
    setCopy(row);
    setSelection(
      !row
        ? ['']
        : row.equipmentIds.length
          ? row.equipmentIds.map((id) => id.toLowerCase())
          : ['all'],
    );
  }

  function scopeLabel(ids: readonly string[]) {
    return ids.length
      ? ids.map((id) => names.get(id.toLowerCase()) ?? id).join('; ')
      : 'Whole plant';
  }

  function showFailure(message: string) {
    setFailure(message);
    announce(message);
  }

  async function add(form: HTMLFormElement) {
    if (writing.current || busy || pending || !settled) return;
    const values = new FormData(form);
    const startsLocal = String(values.get('start'));
    const endsLocal = String(values.get('end'));
    const reason = String(values.get('reason')).trim();
    const kind = values.get('kind');
    const wholePlant = selection.length === 1 && selection[0] === 'all';
    if (!startsLocal || !endsLocal) return showFailure('Enter the start and end in plant time.');
    if (endsLocal <= startsLocal) return showFailure('End must be later than start.');
    if (!reason) return showFailure('Enter a reason for the exception.');
    if (!wholePlant && (!selection.length || !selection.every((id) => names.has(id))))
      return showFailure('Select a machine or the whole plant.');
    const input = createCalendarDeviation.input.safeParse({
      startsLocal,
      endsLocal,
      reason,
      kind,
      equipmentIds: wholePlant ? [] : selection,
    });
    if (!input.success) return showFailure('Check the exception kind, machine and local dates.');
    writing.current = true;
    setBusy(true);
    setFailure('');
    let id: string;
    try {
      const result = await create({ variables: { input: input.data } });
      if (!result.data?.coreCreateCalendarDeviation.id) throw new Error();
      id = result.data.coreCreateCalendarDeviation.id;
    } catch (error) {
      writing.current = false;
      setBusy(false);
      showFailure(
        hasErrorCode(error, 'core.calendar_deviation_limit')
          ? 'This plant has 500 exceptions. Remove an old exception before adding another.'
          : 'Could not confirm the exception. Check the times and reload the list before trying again.',
      );
      return;
    }
    form.reset();
    setOriginalId(copy?.id);
    setAddedId(id);
    resetDraft();
    announce(
      copy
        ? 'Calendar exception added. Check the copy before removing the original.'
        : 'Calendar exception added.',
    );
    await refresh({ action: 'Added', id });
  }
  return (
    <div className="grid gap-5">
      <p className="text-sm">
        Times are local to the plant ({zone}). A machine exception overrides the whole plant. At the
        same scope, a closure takes priority over overtime.
      </p>
      {canManage && (
        <form
          hidden={!!pending}
          key={copy?.id ?? 'new'}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void add(event.currentTarget);
          }}
        >
          <fieldset disabled={busy || !settled} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Add a closure or overtime</legend>
            {copy && (
              <p className="sm:col-span-2">
                Copy of {copy.reason}. Save and check the new exception, then remove the original
                separately. Both apply until you remove it.
              </p>
            )}
            <Field>
              <FieldLabel htmlFor="exception-kind">Kind</FieldLabel>
              <NativeSelect
                id="exception-kind"
                name="kind"
                className="w-full"
                defaultValue={copy?.kind}
                ref={(element) => {
                  if (focusCopy.current && element) {
                    focusCopy.current = false;
                    element.focus();
                  }
                }}
              >
                <NativeSelectOption value="nonWorking">Closure</NativeSelectOption>
                <NativeSelectOption value="overtime">Overtime</NativeSelectOption>
              </NativeSelect>
            </Field>
            <ExceptionMachines names={names} selection={selection} onChange={setSelection} />
            <Field>
              <FieldLabel htmlFor="exception-start">Start in plant time</FieldLabel>
              <Input
                id="exception-start"
                name="start"
                type="datetime-local"
                defaultValue={copy?.startsLocal}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="exception-end">End in plant time</FieldLabel>
              <Input
                id="exception-end"
                name="end"
                type="datetime-local"
                defaultValue={copy?.endsLocal}
                required
              />
            </Field>
            <TextareaField
              rows={2}
              name="reason"
              label="Reason"
              defaultValue={copy?.reason}
              required
              maxLength={500}
            />
            <Button className="self-end justify-self-start" loading={busy} type="submit">
              Add exception
            </Button>
            {copy && (
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  resetDraft();
                  title.current?.focus();
                }}
              >
                Cancel copy
              </Button>
            )}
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
        {pending ? (
          <div>
            <p className="break-words">
              {pending.change.action} exception {pending.change.id}. {pending.message}
            </p>
            {!busy && (
              <Button onClick={() => void refresh(pending.change)}>Retry list refresh</Button>
            )}
          </div>
        ) : !rows.length ? (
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
              {rows.map((row) => {
                const deletion = deleteCalendarDeviation.input.safeParse({ id: row.id });
                const copyable = canCopy(row.equipmentIds);
                const kind = row.kind === 'overtime' ? 'Overtime' : 'Closure';
                const marker =
                  originalId === row.id ? 'Original' : addedId === row.id ? 'Added' : '';
                const heading = marker ? `${marker} ${kind}` : kind;
                const label = `${heading}: ${row.reason}, ${row.id}`;
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      {kind}
                      {marker && <strong className="block">{marker}</strong>}
                      <span className="block w-32 break-all whitespace-normal text-xs">
                        {row.id}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {scopeLabel(row.equipmentIds)}
                    </TableCell>
                    <TableCell>{row.startsLocal.replace('T', ' ')}</TableCell>
                    <TableCell>{row.endsLocal.replace('T', ' ')}</TableCell>
                    <TableCell className="wrap-anywhere whitespace-pre-wrap">
                      {row.reason}
                    </TableCell>
                    {canManage && (
                      <TableCell>
                        <Button
                          type="button"
                          variant="outline"
                          className="mr-2"
                          disabled={busy || !settled || !!copy || !copyable}
                          aria-label={`Copy ${label}`}
                          onClick={() => resetDraft(row)}
                        >
                          Copy
                        </Button>
                        {settled && !copyable && (
                          <p className="whitespace-normal">
                            Cannot copy: check that all machines are available and distinct.
                          </p>
                        )}
                        <ConfirmDialog
                          trigger={
                            <Button
                              variant="outline"
                              disabled={busy || copy?.id === row.id || !deletion.success}
                              aria-label={`Remove ${label}`}
                            >
                              Remove
                            </Button>
                          }
                          title="Remove calendar exception?"
                          description={`${heading}. Removing this exception changes available working time.`}
                          destructive
                          confirmLabel="Remove exception"
                          focusAfterConfirm={() => title.current}
                          onConfirm={async () => {
                            if (!deletion.success || writing.current || busy || copy?.id === row.id)
                              throw new Error('This exception cannot be removed now.');
                            writing.current = true;
                            try {
                              const result = await remove({ variables: { input: deletion.data } });
                              if (result.data?.coreDeleteCalendarDeviation.id !== row.id)
                                throw new Error();
                            } catch {
                              writing.current = false;
                              throw new Error(
                                'Could not confirm removal. Reload the list before trying again.',
                              );
                            }
                            announce('Calendar exception removed.');
                            await refresh({ action: 'Removed', id: row.id });
                          }}
                        >
                          <section
                            aria-label="Exception details"
                            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll the reason and machine list here.
                            tabIndex={0}
                            onKeyDown={(event) => {
                              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
                                return;
                              if (event.key !== 'Home' && event.key !== 'End') return;
                              // A viewport resize can interrupt the browser's animated key scroll.
                              event.preventDefault();
                              const details = event.currentTarget;
                              details.scrollTop = event.key === 'Home' ? 0 : details.scrollHeight;
                            }}
                            className="grid max-h-[clamp(--spacing(16),calc(100dvh_-_--spacing(76)),--spacing(40))] gap-2 overflow-y-auto wrap-anywhere text-sm focus-visible:outline-2 focus-visible:outline-(--focus-outline)"
                          >
                            <p>
                              {row.startsLocal.replace('T', ' ')} to{' '}
                              {row.endsLocal.replace('T', ' ')} (plant time)
                            </p>
                            <p>ID: {row.id}</p>
                            <p className="whitespace-pre-wrap">{row.reason}</p>
                            {row.equipmentIds.length ? (
                              <>
                                <p>
                                  Applies to{' '}
                                  {row.equipmentIds.length === 1
                                    ? 'one machine'
                                    : `${row.equipmentIds.length} machines`}
                                  :
                                </p>
                                <ul className="grid gap-1">
                                  {row.equipmentIds.map((id) => (
                                    <li key={id}>{names.get(id.toLowerCase()) ?? id}</li>
                                  ))}
                                </ul>
                              </>
                            ) : (
                              <p>Applies to: Whole plant</p>
                            )}
                          </section>
                        </ConfirmDialog>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
