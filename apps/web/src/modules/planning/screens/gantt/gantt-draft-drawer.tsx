// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatNumber, formatPlantDateTime, type Presentation } from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ConfirmDialog } from '../../../../ui/components/confirm-dialog/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { isBrowserZone } from '../../../../ui/lib/browser-zone.ts';
import { detailsOf, hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Badge } from '../../../../ui/primitives/badge.tsx';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../../../ui/primitives/sheet.tsx';
import { DraftNotice } from '../../draft-notice.tsx';
import type { Run } from '../../gantt-data.ts';
import {
  type DraftChange,
  type DraftConflict,
  type DraftSplit,
  type DraftStatus,
  draftChangeCount,
  type GanttDraft,
  runSummary,
} from '../../gantt-draft.ts';
import type { DraftHistory } from '../../planning-draft.tsx';
import { reservationSince } from '../../reservation-text.ts';

/** Why Save is drawn disabled until the plan server exists (plan 18, phase 2). */
export const saveReason = 'Saving needs the plan server.';

export interface GanttDraftDrawerProps {
  readonly open: boolean;
  readonly onClose: (reason?: 'saved') => void;
  readonly draft: GanttDraft;
  readonly conflicts: readonly DraftConflict[];
  readonly timeZone: string;
  readonly machineName: (code: string | undefined) => string;
  readonly onCascadeFromHere: (conflict: DraftConflict) => void;
  readonly onMoveBack: (conflict: DraftConflict) => void;
  readonly onDiscardChange: (jobOrderId: string) => void;
  /** Split run on a run of the draft: the run and its moves go (ADR 0083 rule 7). */
  readonly onSplitRun: (runId: string) => void;
  readonly history: DraftHistory;
  /** The element that takes focus once the drawer has closed. */
  readonly finalFocus: () => HTMLElement | null;
}

/** "1 change", "6 changes". */
export function changesText(count: number): string {
  return count === 1 ? '1 change' : `${count} changes`;
}

/** One conflict line (plan 18, Resolving a break in the draft) with the actions that fit its kind. */
function ConflictLine({
  at,
  isSplit,
  canEdit,
  conflict,
  onCascadeFromHere,
  onMoveBack,
}: {
  readonly conflict: DraftConflict;
  readonly at: (ms: number) => string;
  readonly canEdit: boolean;
  readonly onCascadeFromHere: () => void;
  readonly onMoveBack: () => void;
  readonly isSplit: boolean;
}) {
  const precedence = ['LEAD_TIME', 'SEND_AHEAD', 'LAST_PIECE'].includes(conflict.code);
  return (
    <li
      className="grid gap-1.5 rounded-md border border-late-foreground/40 p-2"
      data-conflict={conflict.code}
    >
      <p className="text-[0.8125rem] leading-[1.125rem]">
        {conflict.text}
        {conflict.pastStartMs !== undefined && ` ${at(conflict.pastStartMs)}, before now`}
        {conflict.clearsAtMs !== undefined && `; clears at ${at(conflict.clearsAtMs)}`} (
        {conflict.code})
      </p>
      {!isSplit && (
        <div className="flex flex-wrap gap-1.5">
          {precedence && (
            <Button
              disabled={!canEdit}
              variant="outline"
              className="h-7 px-2.5 text-xs"
              onClick={onCascadeFromHere}
            >
              Cascade from here
            </Button>
          )}
          <Button
            disabled={!canEdit}
            variant="outline"
            className="h-7 px-2.5 text-xs"
            onClick={onMoveBack}
          >
            Move back
          </Button>
        </div>
      )}
    </li>
  );
}

function statusLabel(row: DraftStatus) {
  if (row.status === 'ROW_GONE') return 'Job removed or cancelled';
  if (row.status === 'LOCK_LOST')
    return row.heldByOther ? 'Reservation lost' : 'Reservation expired';
  return row.status && row.status !== 'OK' ? row.status : 'Ready to save';
}

/** A run of the draft as one line (plan 18, Runs): what it did, with Split run as its action. */
function RunLine({
  run,
  draft,
  onSplit,
}: {
  readonly run: Run;
  readonly draft: GanttDraft;
  readonly onSplit: () => void;
}) {
  return (
    <li
      className="grid gap-1 border-b border-border py-1.5 last:border-b-0"
      data-draft-run={run.id}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs font-semibold">Run of {run.article}</span>
        <Badge variant="outline">Ready to save</Badge>
        <span className="grow" />
        <Button variant="ghost" className="h-7 px-2 text-xs" onClick={onSplit}>
          Split run
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {`Run of ${run.article}: ${runSummary(draft, run)}`}
      </p>
    </li>
  );
}

function conflictDetail(row: DraftStatus, timeZone: string, formats: Presentation) {
  if (row.status === 'STALE') {
    if (row.operationLocked) return 'Operation locked';
    return row.changedByName
      ? `Planning fields changed by ${row.changedByName}`
      : 'Job changed since you drafted it';
  }
  if (row.status !== 'LOCK_LOST' || !row.heldByOther) return null;
  const holder = row.holderName ?? 'another planner';
  return `Reserved by ${reservationSince(holder, row.takenAt, timeZone, formats)}`;
}

function SplitReview({
  split,
  rebase,
}: {
  readonly split: DraftSplit;
  readonly rebase: ((id: string, reviewed: DraftSplit) => void) | undefined;
}) {
  const { review } = split;
  const formats = usePresentation();
  if (split.status !== 'STALE' || split.operationLocked || split.heldByOther) return null;
  if (!review)
    return <p>Load the order on the board or Gantt to review the latest planned quantity.</p>;
  return (
    <>
      <p>
        Planned quantity: {formatNumber(review.quantity, formats)}.{' '}
        {review.remaining
          ? `Remaining after split: ${formatNumber(review.remaining, formats)}.`
          : 'Discard this split and choose a smaller quantity.'}
      </p>
      {review.remaining && (
        <Button
          key={review.version}
          variant="outline"
          disabled={!rebase}
          aria-label={`Reapply split of ${split.displayNumber}`}
          onClick={() => rebase?.(split.jobOrderId, split)}
        >
          Reapply split
        </Button>
      )}
    </>
  );
}

function ChangeLine({
  at,
  formats,
  discard,
  past,
  change,
  rebase,
  timeZone,
  machineName,
}: {
  readonly change: DraftChange;
  readonly at: (ms: number) => string;
  readonly formats: Presentation;
  readonly past: boolean;
  readonly discard: ReactNode;
  readonly rebase: ((id: string) => void) | undefined;
  readonly timeZone: string;
  readonly machineName: (code: string | undefined) => string;
}) {
  return (
    <li
      className="grid gap-1 border-b border-border py-1.5 last:border-b-0"
      data-draft-row={change.jobOrderId}
    >
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs font-semibold">{change.displayNumber}</span>
        <Badge variant="outline">
          {past && change.status !== 'ROW_GONE' ? 'Start has passed' : statusLabel(change)}
        </Badge>
        <span className="grow" />
        {change.status === 'STALE' && !change.operationLocked && !change.heldByOther && (
          <Button variant="outline" disabled={!rebase} onClick={() => rebase?.(change.jobOrderId)}>
            Reapply to latest job
          </Button>
        )}
        {discard}
      </div>
      {conflictDetail(change, timeZone, formats)}
      <p className="text-xs text-muted-foreground">
        {change.equipment === change.equipmentId
          ? 'Machine unavailable'
          : machineName(change.equipment)}
        , {at(change.to.setupStartMs)} to {at(change.to.endMs)}
        {change.from !== undefined && `; was ${at(change.from.setupStartMs)}`}
        {change.reason === 'cascade' && '; moved by the cascade'}
        {change.reason === 'run' && '; placed by the run'}
        {change.reason === 'snappedToRelease' && '; snapped to its release'}
        {change.reason === 'snappedToLastPiece' && '; snapped to its last-piece bound'}
      </p>
    </li>
  );
}

/**
 * The My draft drawer (plan 18, Resolving a break in the draft; D3 DR1): the changes of the
 * planner's draft with their status, every conflict the draft creates as one line with the actions
 * that fit it, Save changes and Discard draft, which asks first. The
 * conflict count is announced politely when it changes.
 */
export function GanttDraftDrawer({
  open,
  onClose,
  draft,
  conflicts,
  timeZone,
  machineName,
  onCascadeFromHere,
  onMoveBack,
  onDiscardChange,
  onSplitRun,
  history,
  finalFocus,
}: GanttDraftDrawerProps) {
  const reasonId = useId();
  const formats = usePresentation();
  const at = useMemo(() => {
    const plant = { ...formats, timeZone };
    const local = isBrowserZone(timeZone);
    return (ms: number) => formatPlantDateTime(ms, plant, { zoneName: local ? 'auto' : 'always' });
  }, [formats, timeZone]);
  const saveButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const discards = useRef(new Map<string, HTMLButtonElement>());
  const pending = useRef<{ id: string; label: string } | { beforeUndo: Set<string> } | null>(null);
  // Consume the request on the local edit, before any server refresh can move focus.
  useLayoutEffect(() => {
    const request = pending.current;
    pending.current = null;
    if (!open || !request) return;
    if ('beforeUndo' in request) {
      for (const [id, button] of discards.current) {
        if (!request.beforeUndo.has(id)) {
          button.focus();
          break;
        }
      }
    } else if (!discards.current.has(request.id)) {
      announce(`Discarded ${request.label}.`);
      (history.undo ? undoButton : title).current?.focus();
    }
  });
  function discardButton(row: DraftChange | DraftSplit) {
    const id = row.jobOrderId;
    const split = 'newJobOrderId' in row;
    const label = `${split ? 'split' : 'move'} of ${row.displayNumber}`;
    return (
      <Button
        ref={(button) => {
          if (button) discards.current.set(id, button);
          else discards.current.delete(id);
        }}
        variant="ghost"
        className={split ? undefined : 'h-7 px-2 text-xs'}
        disabled={!history.canEdit}
        aria-label={`Discard ${label}`}
        onClick={() => {
          pending.current = { id, label };
          onDiscardChange(id);
        }}
      >
        Discard
      </Button>
    );
  }
  const { server } = history;
  const [reason, setReason] = useState('');
  const confirm = hasErrorCode(server?.error, 'planning.confirm_conflicts');
  const past = detailsOf(server?.error, 'planning.job_order.past');
  useEffect(() => {
    if (!confirm) setReason('');
  }, [confirm]);
  const splits = draft.splits ?? [];
  const rows = [...draft.changes, ...splits];
  const reservationReason = rows.some((change) => change.heldByOther)
    ? 'Wait for the other planner to release the order or discard the affected changes.'
    : rows.some((change) => change.status === 'LOCK_LOST' && !change.holderIsMe)
      ? 'Choose Extend lock to reserve the order again before saving.'
      : undefined;
  const blocked =
    !!reservationReason ||
    rows.some((change) => change.status && change.status !== 'OK' && change.status !== 'LOCK_LOST');
  const disabled =
    !server?.canSave ||
    blocked ||
    !history.canEdit ||
    server.phase === 'writing' ||
    !!past ||
    hasErrorCode(server.error, 'planning.schedule_conflict') ||
    hasErrorCode(server.error, 'planning.review_changed') ||
    hasErrorCode(server.error, 'planning.draft_stale') ||
    (confirm && reason.trim().length < 3);
  const count = draftChangeCount(draft);
  const ownChanges = draft.changes.filter((change) => change.runId === undefined);
  const spokenConflicts = useRef(conflicts.length);
  useEffect(() => {
    if (conflicts.length === spokenConflicts.current) return;
    spokenConflicts.current = conflicts.length;
    if (count > 0) {
      announce(
        conflicts.length === 1
          ? '1 conflict in your draft'
          : `${conflicts.length} conflicts in your draft`,
      );
    }
  }, [conflicts.length, count]);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        data-draft-drawer
        finalFocus={() => finalFocus() ?? undefined}
        className="w-80 gap-3 overflow-y-auto p-4 text-sm sm:max-w-sm"
      >
        <SheetHeader className="p-0">
          <SheetTitle ref={title} tabIndex={-1} className="text-base font-semibold">
            {count === 0 ? 'My draft' : `My draft, ${changesText(count)}`}
          </SheetTitle>
          <SheetDescription className="text-data">
            The board and Gantt share your draft. Save writes it to the plan.
          </SheetDescription>
        </SheetHeader>
        {server && <DraftNotice draft={draft} history={history} />}
        <div className="flex gap-2">
          <Button
            ref={undoButton}
            variant="outline"
            className="min-h-(--nm-target-min) min-w-(--nm-target-min) aria-disabled:opacity-50"
            aria-disabled={!history.undo}
            onClick={() => {
              if (!history.undo) return;
              pending.current = { beforeUndo: new Set(discards.current.keys()) };
              history.undo();
            }}
          >
            Undo
          </Button>
          <Button
            variant="outline"
            className="min-h-(--nm-target-min) min-w-(--nm-target-min) aria-disabled:opacity-50"
            aria-disabled={!history.redo}
            onClick={history.redo}
          >
            Redo
          </Button>
        </div>
        {count === 0 ? (
          <p className="text-[0.8125rem]">No changes in your draft</p>
        ) : (
          <>
            {conflicts.length === 0 ? (
              confirm ? null : splits.length ? (
                <p>Save checks the schedule with the reduced quantities.</p>
              ) : (
                <p className="text-[0.8125rem] text-muted-foreground">No conflicts in your draft</p>
              )
            ) : (
              <ul
                aria-label={
                  conflicts.length === 1
                    ? '1 conflict in your draft'
                    : `${conflicts.length} conflicts in your draft`
                }
                className="grid gap-1.5"
              >
                {conflicts.map((conflict) => (
                  <ConflictLine
                    at={at}
                    isSplit={splits.some((split) => split.jobOrderId === conflict.draftRow)}
                    canEdit={history.canEdit}
                    key={`${conflict.code}-${conflict.rows.join('-')}`}
                    conflict={conflict}
                    onCascadeFromHere={() => onCascadeFromHere(conflict)}
                    onMoveBack={() => onMoveBack(conflict)}
                  />
                ))}
              </ul>
            )}
            {draft.runs.length > 0 && (
              <ul aria-label="Runs" className="grid">
                {draft.runs.map((run) => (
                  <RunLine
                    key={run.id}
                    run={run}
                    draft={draft}
                    onSplit={() => onSplitRun(run.id)}
                  />
                ))}
              </ul>
            )}
            {splits.length > 0 && (
              <ul aria-label="Job splits" className="grid gap-2">
                {splits.map((split) => (
                  <li key={split.jobOrderId} className="grid gap-1">
                    <p>
                      Split {formatNumber(split.quantity, formats)} from {split.displayNumber} into
                      a new unplaced job.
                    </p>
                    <div className="flex items-center justify-between">
                      <Badge variant="outline">{statusLabel(split)}</Badge>
                      {discardButton(split)}
                    </div>
                    {conflictDetail(split, timeZone, formats)}
                    <SplitReview
                      split={split}
                      rebase={
                        history.canEdit && server?.canSave && !past && server.phase !== 'writing'
                          ? server.rebase
                          : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
            {ownChanges.length > 0 && (
              <ul aria-label="Changes" className="grid">
                {ownChanges.map((change) => (
                  <ChangeLine
                    at={at}
                    discard={discardButton(change)}
                    past={past?.jobOrderId === change.jobOrderId}
                    rebase={past || server?.phase === 'writing' ? undefined : server?.rebase}
                    key={change.jobOrderId}
                    change={change}
                    timeZone={timeZone}
                    formats={formats}
                    machineName={machineName}
                  />
                ))}
              </ul>
            )}
            {confirm && (
              <TextField
                label="Reason"
                value={reason}
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                ref={saveButton}
                aria-disabled={disabled}
                aria-describedby={disabled ? reasonId : undefined}
                className="h-8 px-3"
                onClick={async () => {
                  if (!disabled && (await server?.save(confirm ? reason.trim() : undefined)))
                    onClose('saved');
                }}
              >
                Save changes
              </Button>
              {confirm && server && (
                <Button
                  variant="outline"
                  className="h-8 px-3"
                  onClick={() => {
                    server.backToDraft();
                    saveButton.current?.focus();
                  }}
                >
                  Back to draft
                </Button>
              )}
              <ConfirmDialog
                trigger={
                  <Button disabled={!history.canEdit} variant="outline" className="h-8 px-3">
                    Discard draft
                  </Button>
                }
                title={`Discard all ${changesText(count)}?`}
                description="This removes every change in your draft. The saved plan stays the same."
                confirmLabel={`Discard ${changesText(count)}`}
                destructive
                onConfirm={async () => history.clear()}
              />
            </div>
            {disabled && (
              <p id={reasonId} className="text-xs text-muted-foreground">
                {!server
                  ? saveReason
                  : !server.canSave
                    ? 'You need permission to schedule job orders.'
                    : blocked
                      ? (reservationReason ??
                        'Resolve or discard unavailable changes before saving.')
                      : confirm
                        ? 'Enter a reason of 3 to 500 characters.'
                        : 'Wait for the draft to sync or resolve the conflict.'}
              </p>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
