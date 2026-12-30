// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import {
  type CalendarShift,
  calendarWeeks,
  createCalendarVersion,
  updateCalendarVersion,
} from '@northmes/core-contracts';
import { useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { Input } from '../../../../ui/primitives/input.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { CalendarTimeZones } from './calendar-time-zones.graphql.ts';
import { CoreCreateCalendarVersion } from './create-calendar-version.graphql.ts';
import { CoreUpdateCalendarVersion } from './update-calendar-version.graphql.ts';

export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
export interface VersionDraft {
  id: string;
  calendarId?: string;
  expectedVersion?: number;
  effectiveFrom: string;
  name: string;
  weeks: CalendarShift[][];
  weekRule: string;
}

function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => (index === i ? value : item));
}

function ShiftFields({
  shift,
  index,
  prefix,
  change,
  remove,
}: {
  shift: CalendarShift;
  index: number;
  prefix: string;
  change: (shift: CalendarShift) => void;
  remove: () => void;
}) {
  const breaks = shift.breaks;
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-md border p-3">
      <legend className="px-1 font-medium">Shift {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field>
          <FieldLabel htmlFor={`${prefix}-day`}>Day</FieldLabel>
          <NativeSelect
            id={`${prefix}-day`}
            value={shift.isoWeekday}
            onChange={(e) => change({ ...shift, isoWeekday: Number(e.target.value) })}
          >
            {weekdays.map((day, i) => (
              <NativeSelectOption key={day} value={i + 1}>
                {day}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <TextField
          label="Shift name"
          maxLength={80}
          value={shift.label ?? ''}
          onChange={(e) => change({ ...shift, label: e.target.value || undefined })}
        />
        {(['start', 'end'] as const).map((key) => (
          <Field key={key}>
            <FieldLabel htmlFor={`${prefix}-${key}`}>
              {key === 'start' ? 'Start' : 'End'}
            </FieldLabel>
            <Input
              type="time"
              required
              id={`${prefix}-${key}`}
              value={shift[key]}
              onChange={(e) => change({ ...shift, [key]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      {breaks.map((pause, i) => (
        <div key={`${prefix}-break-${i}`} className="flex flex-wrap items-end gap-3">
          {(['start', 'end'] as const).map((key) => (
            <Field key={key} className="w-auto">
              <FieldLabel htmlFor={`${prefix}-${i}-${key}`}>
                Break {i + 1} {key}
              </FieldLabel>
              <Input
                type="time"
                required
                id={`${prefix}-${i}-${key}`}
                value={pause[key]}
                onChange={(e) =>
                  change({
                    ...shift,
                    breaks: replace(breaks, i, { ...pause, [key]: e.target.value }),
                  })
                }
              />
            </Field>
          ))}
          <Button
            type="button"
            variant="ghost"
            onClick={() => change({ ...shift, breaks: breaks.filter((_, j) => j !== i) })}
          >
            Remove break {i + 1}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={breaks.length >= 48}
          onClick={() => change({ ...shift, breaks: [...breaks, { start: '', end: '' }] })}
        >
          Add break
        </Button>
        <Button type="button" variant="ghost" onClick={remove}>
          Remove shift
        </Button>
      </div>
    </fieldset>
  );
}

export function VersionEditor({
  draft,
  first,
  cancel,
  saved,
}: {
  draft: VersionDraft;
  first: boolean;
  cancel: () => void;
  saved: () => Promise<void>;
}) {
  const [create] = useMutation(CoreCreateCalendarVersion);
  const zones = useQuery(CalendarTimeZones, { skip: !first, fetchPolicy: 'no-cache' });
  const [update] = useMutation(CoreUpdateCalendarVersion);
  const [weeks, setWeeks] = useState(draft.weeks);
  const [weekRule, setWeekRule] = useState(draft.weekRule);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [reloadMessage, setReloadMessage] = useState('');
  const [confirmDate, setConfirmDate] = useState('');
  const [date, setDate] = useState(draft.effectiveFrom);
  const editing = draft.expectedVersion !== undefined;
  function showFailure(message: string) {
    setFailure(message);
    announce(message);
  }
  function requireReload(message: string) {
    setReloadMessage(message);
    announce(message);
  }
  async function submit(form: HTMLFormElement) {
    if (busy || reloadMessage) return;
    const values = new FormData(form);
    const pattern = calendarWeeks.safeParse(weeks);
    if (!pattern.success)
      return showFailure(
        'Enter at least one shift. Check that start and end differ and each break fits inside its shift.',
      );
    if (weekRule === 'isoParity' && weeks.length !== 2)
      return showFailure('ISO parity needs exactly two weeks, odd then even.');
    const common = {
      id: draft.id,
      effectiveFrom: date,
      weekRule,
      weeksJson: JSON.stringify(pattern.data),
      confirmed: confirmDate === date,
    };
    const result = editing
      ? updateCalendarVersion.input.safeParse({ ...common, expectedVersion: draft.expectedVersion })
      : createCalendarVersion.input.safeParse({
          ...common,
          ...(draft.calendarId
            ? { calendarId: draft.calendarId }
            : { calendarName: values.get('name') }),
          ...(first && {
            timeZone: String(values.get('zone')).trim(),
            productionDayStart: values.get('dayStart'),
          }),
        });
    if (!result.success)
      return showFailure(
        'Check the name, date and times. The pattern must fit in 250,000 characters.',
      );
    setBusy(true);
    setFailure('');
    try {
      const input = result.data;
      if ('expectedVersion' in input) await update({ variables: { input } });
      else await create({ variables: { input } });
    } catch (error) {
      setBusy(false);
      if (isForbidden(error))
        return requireReload(
          'You no longer have permission to save working hours. Reload to check your access.',
        );
      if (hasErrorCode(error, 'core.version_conflict'))
        return requireReload(
          'Another user changed this version. Reload working hours before editing.',
        );
      if (hasErrorCode(error, 'core.calendar_confirmation_required')) {
        setConfirmDate(date);
        return showFailure(
          'This version starts partway through a week. Confirm the start date to save.',
        );
      }
      if (hasErrorCode(error, 'core.plant_clock_frozen'))
        return requireReload(
          'Another administrator set the plant clock. Reload working hours to see the saved settings.',
        );
      if (
        CombinedGraphQLErrors.is(error) &&
        error.errors.some(({ extensions }) => extensions?.code === 'BAD_USER_INPUT')
      )
        return showFailure(
          first
            ? 'Check the plant time zone and shift times. The production day must start at a time that occurs once every day.'
            : 'Check the date, rotation and shift times.',
        );
      if (hasErrorCode(error, 'core.calendar_frozen'))
        return showFailure(
          'Frozen hours cannot change. Create a version with a future start date.',
        );
      if (hasErrorCode(error, 'core.calendar_date_taken'))
        return showFailure('Another version starts on that date. Choose a different date.');
      if (hasErrorCode(error, 'core.calendar_name_taken'))
        return showFailure('Choose a different calendar name.');
      return requireReload(
        'Could not confirm the save. Reload working hours and check the saved versions before trying again.',
      );
    }
    await saved();
  }
  return (
    <form
      className="max-w-4xl"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      <fieldset disabled={busy || !!reloadMessage} className="grid min-w-0 gap-4">
        <legend className="mb-3 text-lg font-semibold">
          {draft.calendarId
            ? `${editing ? 'Edit version' : 'New version'} for ${draft.name}`
            : 'New calendar'}
        </legend>
        {!draft.calendarId && (
          <TextField label="Calendar name" name="name" required maxLength={80} />
        )}
        {first && (
          <>
            <p>Saving fixes the plant time zone and production day start for all calendars.</p>
            <TextField
              label="Time zone"
              required
              name="zone"
              list="plant-zones"
              hint={
                zones.error
                  ? 'Suggestions unavailable. Enter the exact time zone, for example Europe/Stockholm.'
                  : 'Enter the plant time zone, for example Europe/Stockholm.'
              }
            />
            <datalist id="plant-zones">
              {zones.data?.coreCalendarTimeZones.map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>
            <Field>
              <FieldLabel htmlFor="day-start">Production day start</FieldLabel>
              <Input type="time" name="dayStart" id="day-start" required />
            </Field>
          </>
        )}
        <Field>
          <FieldLabel htmlFor="effective">Effective from</FieldLabel>
          <Input
            type="date"
            id="effective"
            required
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setConfirmDate('');
              setFailure('');
            }}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="week-rule">Rotation</FieldLabel>
          <NativeSelect
            id="week-rule"
            value={weekRule}
            onChange={(e) => setWeekRule(e.target.value)}
          >
            <NativeSelectOption value="anchored">
              Repeat from the first Monday of the starting week
            </NativeSelectOption>
            <NativeSelectOption value="isoParity">Odd and even ISO weeks</NativeSelectOption>
          </NativeSelect>
        </Field>
        <p>Enter plant times. An end earlier than the start means the next day.</p>
        {weeks.map((shifts, w) => {
          const change = (next: CalendarShift[]) => setWeeks(replace(weeks, w, next));
          return (
            <fieldset key={`${draft.id}-${w}`} className="grid min-w-0 gap-3">
              <legend className="mb-2 font-semibold">
                {weekRule === 'isoParity' && w < 2
                  ? w === 0
                    ? 'Odd weeks'
                    : 'Even weeks'
                  : `Week ${w + 1}`}
              </legend>
              {shifts.map((shift, i) => (
                <ShiftFields
                  key={`${w}-${i}`}
                  prefix={`shift-${w}-${i}`}
                  index={i}
                  shift={shift}
                  change={(next) => change(replace(shifts, i, next))}
                  remove={() => change(shifts.filter((_, j) => i !== j))}
                />
              ))}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={shifts.length >= 168}
                  onClick={() =>
                    change([...shifts, { isoWeekday: 1, start: '', end: '', breaks: [] }])
                  }
                >
                  Add shift
                </Button>
                {weeks.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setWeeks(weeks.filter((_, i) => i !== w))}
                  >
                    Remove week
                  </Button>
                )}
              </div>
            </fieldset>
          );
        })}
        <Button
          type="button"
          className="justify-self-start"
          variant="outline"
          disabled={weeks.length >= (weekRule === 'isoParity' ? 2 : 53)}
          onClick={() => setWeeks([...weeks, []])}
        >
          Add week
        </Button>
        {failure && <p>{failure}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>
            {confirmDate ? 'Confirm start date and save' : 'Save working hours'}
          </Button>
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        </div>
      </fieldset>
      {reloadMessage && (
        <div className="mt-4 grid gap-2">
          <p>{reloadMessage}</p>
          <Button type="button" onClick={() => window.location.reload()}>
            Reload working hours
          </Button>
        </div>
      )}
    </form>
  );
}
