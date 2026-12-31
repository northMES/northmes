// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  dateFormatHint,
  formatDuration,
  formatPlantDate,
  formatPlantDateTime,
  formatPlantTime,
  type PlantPresentation,
} from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/primitives/dialog.tsx';
import { RadioGroup, RadioGroupItem } from '../../../../ui/primitives/radio-group.tsx';
import type { GanttSnapshot } from '../../gantt-data.ts';
import {
  type MovePreview,
  moveNowMs,
  previewOf,
  refusalMessage,
  stepLaterStart,
} from '../../screens/gantt/gantt-move.ts';
import type { JobOrderRow } from '../../screens/gantt/gantt-rows.ts';
import { startOf, startText } from './move-dialog-start.ts';

export interface MoveDialogProps {
  readonly open: boolean;
  /** Keep the planner's input while a board refresh temporarily prevents moves. */
  readonly canMove: boolean;
  /** The job order the dialog moves, kept while it closes so it fades out with its content. */
  readonly row: JobOrderRow | undefined;
  /** The plan with the planner's draft applied, which the Ends and Overlaps columns read. */
  readonly snapshot: GanttSnapshot;
  readonly machineName: (code: string) => string;
  /** The zoom preset's snap step, which the step buttons move the start by. */
  readonly stepMs: number;
  /** The preset's name, "Week", for the hint under Start. */
  readonly presetLabel: string;
  /** Runs on Move with the chosen machine and start: the move goes into the draft. */
  readonly onMove: (equipment: string, setupStartMs: number, toolId?: string | null) => void;
  readonly onCancel: () => void;
  /** The element that takes focus once the dialog has closed: its trigger, or the moved block. */
  readonly finalFocus: () => HTMLElement | null;
}

/**
 * The job orders on a machine that a move's span would overlap, past the rows the cascade moves,
 * each with when it ends and whether its order is late (design D3, IN8).
 */
function overlapsOf(
  snapshot: GanttSnapshot,
  preview: MovePreview | undefined,
  equipment: string,
  formats: PlantPresentation,
): string {
  if (
    preview === undefined ||
    preview.refused === 'UNAVAILABLE' ||
    preview.refused === 'TOOL_UNAVAILABLE'
  )
    return 'unknown';
  const { setupStartMs, endMs } = preview.span;
  const names = snapshot.productionOrders.flatMap((order) =>
    order.jobOrders.flatMap((row) => {
      if (row.id === preview.jobOrderId || row.equipment !== equipment) return [];
      const span = preview.ghosts.get(row.id) ?? row.placement;
      if (span === undefined || span.endMs <= setupStartMs || span.setupStartMs >= endMs) return [];
      const analysis = snapshot.analysis.orders[order.id];
      const late = analysis?.late ? `, late by ${formatDuration(-analysis.slackElapsedS)}` : '';
      return [
        `${row.displayNumber} ${order.article}, until ${formatPlantTime(span.endMs, formats)}${late}`,
      ];
    }),
  );
  return names.length === 0 ? 'none' : names.join(', ');
}

/** The first whole minute at or after an instant: the Start field takes whole minutes. */
function firstMinuteFrom(ms: number): number {
  return Math.ceil(ms / 60_000) * 60_000;
}

function focusMachine(group: HTMLDivElement | null) {
  if (!group) return;
  const checked = group.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
  (checked ?? group.querySelector<HTMLElement>('[role="radio"]') ?? group).focus();
}

/**
 * The body of the Move dialog for one job order: its state starts from the row each time the
 * dialog opens, so a dialog closed without Move leaves nothing behind.
 */
function MoveForm({
  row,
  canMove,
  snapshot,
  machineName,
  stepMs,
  presetLabel,
  onMove,
  onCancel,
}: Omit<MoveDialogProps, 'open' | 'row' | 'finalFocus'> & { readonly row: JobOrderRow }) {
  const presentation = usePresentation();
  // A refresh must not reinterpret a slash date. The example plan supplies its own zone.
  const [formats] = useState(() => ({ ...presentation, timeZone: snapshot.plant.timeZone }));
  const placement = row.jobOrder.placement;
  const [opened] = useState(row.jobOrder);
  const placementChanged =
    opened.version !== row.jobOrder.version &&
    (opened.equipment !== row.jobOrder.equipment ||
      opened.placement?.setupStartMs !== placement?.setupStartMs);
  const placementNotice = placementChanged
    ? 'The saved machine or start changed. Reopen Move to review the latest placement.'
    : undefined;
  useEffect(() => {
    if (placementNotice) announce(placementNotice, 'assertive');
  }, [placementNotice]);
  const current = row.jobOrder.equipment ?? row.operation.allowedEquipment[0] ?? '';
  const [savedTool, setSavedTool] = useState(row.jobOrder.toolId);
  const [toolId, setToolId] = useState(row.jobOrder.toolId);
  // Missing choices still let the planner undo a local pick. Never offer to
  // clear a saved tool whose rate the board could not read.
  const recovering = !row.jobOrder.toolId && (!!toolId || !!opened.tools?.length);
  const tools = row.jobOrder.tools ?? (recovering ? [] : undefined);
  // Keep the planner's selection across choice refreshes, but never silently
  // reapply the previous tool against a newly saved placement.
  if (savedTool !== row.jobOrder.toolId) {
    setSavedTool(row.jobOrder.toolId);
    setToolId(row.jobOrder.toolId);
  }
  const unavailable = !!toolId && !!tools && !tools.some((tool) => tool.toolId === toolId);
  const toolError = 'Choose an active tool or select No tool.';
  const previousTool = useRef({ savedTool, unavailable });
  useEffect(() => {
    const previous = previousTool.current;
    previousTool.current = { savedTool, unavailable };
    if (previous.savedTool !== savedTool) {
      announce('The saved tool changed. Review the selection before moving.', 'assertive');
    } else if (unavailable && !previous.unavailable) {
      announce(toolError, 'assertive');
    }
  }, [savedTool, unavailable]);
  const [equipment, setEquipment] = useState(current);
  const [text, setText] = useState(() =>
    placement === undefined ? '' : startText(placement.setupStartMs, formats),
  );
  const [submits, setSubmits] = useState(0);
  const [checkedAt, setCheckedAt] = useState(() => moveNowMs(snapshot));
  // Ends and Overlaps keep the last valid start until Start is valid again (design D3, IN9).
  const [setupStartMs, setSetupStartMs] = useState(placement?.setupStartMs ?? checkedAt);
  // Only typing chooses an instant from wall time. The displayed minute loses
  // seconds and cannot distinguish the two occurrences of a repeated hour.
  const parsed = startOf(text, formats) === undefined ? undefined : setupStartMs;
  const edit = (next: string) => {
    setText(next);
    const instant = startOf(next, formats);
    if (instant !== undefined) setSetupStartMs(instant);
  };
  const ids = useId();
  const startId = `${ids}-start`;
  const toolFieldId = `${ids}-tool`;
  const zone = formatPlantTime(setupStartMs, formats, { zoneName: 'always' }).split(' ').at(-1);
  const startLabel = `Start, plant time (${zone})`;
  const allowed = row.operation.allowedEquipment;
  const machines = useRef<HTMLDivElement>(null);
  const machineRemoved = !allowed.includes(equipment);
  const machineError = machineRemoved
    ? `The selected machine is no longer allowed. ${
        allowed.length ? 'Choose another machine.' : 'No machines are available for this operation.'
      }`
    : undefined;
  useEffect(() => {
    if (machineError) announce(machineError, 'assertive');
  }, [machineError]);
  const wasRemoved = useRef(false);
  useEffect(() => {
    // Another refresh can remove the focused alternative before the planner selects it.
    // Keep focus on Start or any other control the planner has moved to.
    const active = document.activeElement;
    if (
      (machineRemoved && !wasRemoved.current) ||
      (wasRemoved.current && (active === document.body || active === machines.current))
    ) {
      focusMachine(machines.current);
    }
    wasRemoved.current = machineRemoved;
  }, [allowed, machineRemoved]);
  const previews = useMemo(
    () =>
      new Map(
        allowed.map((code) => [
          code,
          previewOf(
            snapshot,
            { jobOrderId: row.id, toolId, setupStartMs, equipment: code, source: 'keyboard' },
            true,
          ),
        ]),
      ),
    [allowed, snapshot, row.id, setupStartMs, toolId],
  );
  const chosen = previews.get(equipment);
  const frozen = chosen?.conflicts.some((conflict) => conflict.kind === 'FROZEN_WINDOW') === true;
  // A start before now is refused with PAST as a drag's would be (ADR 0089): Move keeps the
  // dialog open with the refusal on the field.
  const unchanged =
    placement?.setupStartMs === parsed && equipment === current && toolId === row.jobOrder.toolId;
  const refusal = chosen === undefined ? 'UNAVAILABLE' : chosen.refused;
  const startError = (nowMs: number) => {
    if (parsed === undefined) {
      return `Enter a date and time like ${formatPlantDate('2026-11-03', formats)} ${formatPlantTime('11:30', formats)}.`;
    }
    if (refusal === 'PAST' || (!unchanged && parsed < nowMs))
      return `${refusalMessage(row.jobOrder.displayNumber, 'PAST')} Enter a start at or after ${formatPlantDateTime(firstMinuteFrom(nowMs), formats)}.`;
    if (refusal === undefined || (unavailable && refusal === 'TOOL_UNAVAILABLE')) return undefined;
    const message = refusalMessage(row.jobOrder.displayNumber, refusal);
    return refusal === 'UNAVAILABLE' ? `${message} Try another start or machine.` : message;
  };
  const fieldError = startError(checkedAt);
  const showError = !machineRemoved && submits > 0 && fieldError !== undefined;
  const errors = [
    ...(submits > 0 && unavailable
      ? [{ name: 'tool', fieldId: toolFieldId, message: 'Tool' }]
      : []),
    ...(showError ? [{ name: 'start', fieldId: startId, message: startLabel }] : []),
  ];
  const stepText = formatDuration(stepMs / 1000);
  // A step moves the start one snap from the snapped start the preview shows and writes the
  // snapped start. Backwards, the forward snap of the calendar can land on the same instant again,
  // so the step keeps going back until it is earlier, as move mode's does. It steps on instants,
  // so the hour that a change of clocks repeats is stepped through.
  const snappedAt = (atMs: number) =>
    previewOf(
      snapshot,
      { jobOrderId: row.id, toolId, setupStartMs: atMs, equipment, source: 'keyboard' },
      true,
    )?.span.setupStartMs ?? atMs;
  const step = (direction: -1 | 1) => {
    const from = chosen?.span.setupStartMs ?? setupStartMs;
    // Later from a start before now goes to the first step at or after now, as move mode does.
    let atMs = direction > 0 ? stepLaterStart(from, stepMs, moveNowMs(snapshot)) : from - stepMs;
    for (let count = 0; direction < 0 && count < 500 && snappedAt(atMs) >= from; count += 1) {
      atMs -= stepMs;
    }
    const snapped = snappedAt(atMs);
    setSetupStartMs(snapped);
    setText(startText(snapped, formats));
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Move <span className="font-mono">{row.jobOrder.displayNumber}</span> {row.order.article}
        </DialogTitle>
        <DialogDescription>
          Choose a machine and a start. The move goes into your draft, and Save writes it to the
          plan.
        </DialogDescription>
      </DialogHeader>
      <form
        noValidate
        id={`${ids}-form`}
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canMove || placementChanged) return;
          if (machineRemoved) {
            focusMachine(machines.current);
            return;
          }
          const nowMs = moveNowMs(snapshot);
          setCheckedAt(nowMs);
          setSubmits((count) => count + 1);
          if (parsed !== undefined && !unavailable && startError(nowMs) === undefined) {
            if (toolId === undefined) onMove(equipment, parsed);
            else onMove(equipment, parsed, toolId);
          }
        }}
      >
        {placementNotice && <p className="text-sm text-destructive">{placementNotice}</p>}
        <ErrorSummary
          heading={errors.length === 2 ? '2 fields need attention' : '1 field needs attention'}
          errors={errors}
          focusKey={submits}
        />
        {tools && (tools.length > 0 || row.jobOrder.toolId || recovering) && (
          <SelectField
            id={toolFieldId}
            label="Tool"
            placeholder="No tool"
            value={toolId ?? ''}
            onChange={(event) => setToolId(event.currentTarget.value || null)}
            options={[
              ...(unavailable && toolId ? [{ value: toolId, label: 'Unavailable tool' }] : []),
              ...tools.map((tool) => ({ value: tool.toolId, label: `${tool.code}, ${tool.name}` })),
            ]}
            {...(unavailable && { error: toolError })}
          />
        )}
        <div className="grid gap-1.5">
          <span id={`${ids}-machine`} className="text-xs font-semibold">
            Machine
          </span>
          <RadioGroup
            ref={machines}
            tabIndex={allowed.length ? undefined : -1}
            value={equipment}
            onValueChange={(value) => setEquipment(String(value))}
            aria-labelledby={`${ids}-machine`}
            aria-invalid={machineRemoved}
            aria-describedby={machineRemoved ? `${ids}-machine-error` : `${ids}-machines`}
            className="block"
          >
            <table className="w-full text-start text-[0.8125rem]">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="w-8 px-2 py-1.5">
                    <span className="sr-only">Choose</span>
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-start font-medium">
                    Machine
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-start font-medium">
                    Ends
                  </th>
                  <th scope="col" className="px-2 py-1.5 text-start font-medium">
                    Overlaps at this start
                  </th>
                </tr>
              </thead>
              <tbody>
                {allowed.map((code) => {
                  const preview = previews.get(code);
                  const rowId = `${ids}-${code}`;
                  return (
                    <tr key={code} className="border-b border-border">
                      <td className="px-2 py-1.5">
                        <RadioGroupItem
                          value={code}
                          aria-labelledby={`${rowId}-name`}
                          aria-describedby={`${rowId}-ends ${rowId}-overlaps`}
                        />
                      </td>
                      <th scope="row" id={`${rowId}-name`} className="px-2 py-1.5 text-start">
                        {machineName(code)}
                        {code === current && (
                          <>
                            <span className="sr-only">, </span>
                            <span className="ms-2 rounded-full bg-muted px-1.5 text-xs font-normal">
                              Current
                            </span>
                          </>
                        )}
                      </th>
                      <td id={`${rowId}-ends`} className="px-2 py-1.5 font-mono text-xs">
                        <span className="sr-only">Ends </span>
                        {preview === undefined ||
                        preview.refused === 'UNAVAILABLE' ||
                        preview.refused === 'TOOL_UNAVAILABLE'
                          ? 'unknown'
                          : formatPlantDateTime(preview.span.endMs, formats)}
                      </td>
                      <td id={`${rowId}-overlaps`} className="px-2 py-1.5">
                        <span className="sr-only">Overlaps </span>
                        {overlapsOf(snapshot, preview, code, formats)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </RadioGroup>
          {machineError && (
            <p id={`${ids}-machine-error`} className="text-sm text-destructive">
              {machineError}
            </p>
          )}
          <span id={`${ids}-machines`} className="text-xs text-muted-foreground">
            {allowed.length === 1 ? '1 allowed machine' : `${allowed.length} allowed machines`} for
            operation {row.operation.sequence}, {row.operation.name}.
          </span>
        </div>
        <div className="grid gap-1.5">
          <TextField
            id={startId}
            label={startLabel}
            value={text}
            onChange={(event) => edit(event.target.value)}
            className="font-mono"
            {...(showError && { error: fieldError })}
            hint={`${dateFormatHint(formats)} ${formats.hourCycle === 'h12' ? '2:05 pm or 14:05' : 'HH:mm'}. ${
              frozen
                ? `Starts in the frozen window, which ends at ${formatPlantTime(snapshot.fenceMs, formats)}, so Save asks for a reason. `
                : ''
            }Steps of ${stepText}, the ${presetLabel} snap.`}
          />
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              aria-label={`Start ${stepText} earlier`}
              onClick={() => step(-1)}
            >
              <ChevronLeft aria-hidden />
              {stepText} earlier
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-label={`Start ${stepText} later`}
              onClick={() => step(1)}
            >
              {stepText} later
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </div>
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          form={`${ids}-form`}
          aria-disabled={!canMove || placementChanged}
          className="aria-disabled:opacity-50"
        >
          Move
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * The Move dialog (plan 07, Moving without dragging; design D3, IN8 and IN9), which the board's
 * block menu opens: every allowed machine as a radio with where the job order would end and what it
 * would overlap at the chosen start, the start in plant time with steps of the preset's snap, and
 * Move, which puts the move into the draft as a drag would. A start that is not a date and a time
 * keeps the dialog open with the error summary, which takes focus. Focus starts on the current
 * machine, and Cancel and Escape close without a change.
 */
export function MoveDialog({ open, row, finalFocus, onCancel, ...props }: MoveDialogProps) {
  return (
    <Dialog
      open={open && row !== undefined}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent
        data-move-dialog
        showCloseButton={false}
        initialFocus={() =>
          document.querySelector<HTMLElement>(
            '[data-move-dialog] [role="radio"][aria-checked="true"]',
          )
        }
        finalFocus={() => finalFocus() ?? undefined}
        className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-160"
      >
        {row !== undefined && <MoveForm key={row.id} row={row} onCancel={onCancel} {...props} />}
      </DialogContent>
    </Dialog>
  );
}
