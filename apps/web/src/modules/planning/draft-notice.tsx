// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime } from '@northmes/contracts/format';
import { useEffect, useState } from 'react';
import { announce } from '../../ui/lib/announce.ts';
import { detailsOf, hasErrorCode, refusalMessage } from '../../ui/lib/graphql-errors.ts';
import { Button } from '../../ui/primitives/button.tsx';
import type { GanttDraft } from './gantt-draft.ts';
import type { DraftHistory } from './planning-draft.tsx';
import { canRenewAfterRefusal } from './server-draft.ts';

const reasons = new Map([
  ['FROZEN', 'Inside the frozen window'],
  ['PAST', 'Starts in the past'],
  ['OVERLAP', 'Machine overlap'],
  ['PRECEDENCE', 'Operation sequence conflict'],
  ['planning.job_order.machine_unavailable', 'Machine unavailable'],
  ['planning.job_order.tool_unavailable', 'Tool unavailable. Choose another tool or No tool'],
  ['planning.job_order.not_planned', 'Job is no longer planned'],
  ['planning.job_order.invalid_rates', 'Check operation rates and the planning factor'],
  ['planning.job_order.no_capacity', 'Insufficient working time'],
  ['core.version_conflict', 'Job changed'],
  ['STALE', 'Job changed'],
  ['STARTED', 'Job already started'],
  ['ROW_GONE', 'Job removed or cancelled'],
  ['LOCK_LOST', 'Reservation lost'],
]);

function failure(error: unknown, draft: GanttDraft) {
  if (error === 'split-review-changed')
    return 'The job changed again or is unavailable. Reload the draft and review the split again.';
  if (error === 'reapply-unavailable')
    return 'The job is no longer available for this move. Reload the draft to check its status.';
  const labels = new Map(
    [...draft.changes, ...(draft.splits ?? [])].map((change) => [
      change.jobOrderId,
      change.displayNumber,
    ]),
  );
  const label = (id: string) => labels.get(id) ?? 'another job';
  if (hasErrorCode(error, 'planning.draft_stale'))
    return 'Your draft changed in another tab. Reload it before making more changes.';
  if (hasErrorCode(error, 'planning.review_changed'))
    return 'The reviewed conflicts no longer apply. Reload the draft and check the new times before saving.';
  for (const [code, message] of [
    ['planning.schedule_conflict', 'The schedule changed. Reload your draft and review these jobs'],
    ['planning.confirm_conflicts', 'To save with these conflicts, give a reason'],
    ['planning.order_locked', 'Another planner holds this order'],
  ] as const) {
    const details = detailsOf(error, code);
    if (!details) continue;
    if (Array.isArray(details.conflicts)) {
      const conflicts = details.conflicts.flatMap((item) => {
        if (typeof item?.jobOrderId !== 'string') return [];
        const reason = reasons.get(item.reason) ?? reasons.get(item.kind) ?? item.kind;
        if (typeof reason !== 'string') return [];
        const other =
          typeof item.otherId === 'string'
            ? ` with ${labels.get(item.otherId) ?? (typeof item.otherDisplayNumber === 'string' ? item.otherDisplayNumber : 'another job')}`
            : '';
        return [`${label(item.jobOrderId)}: ${reason}${other}`];
      });
      if (conflicts.length) return `${message}. ${conflicts.join('; ')}.`;
    }
    const ids = details.jobOrderIds;
    const names = Array.isArray(ids)
      ? ids
          .filter((id) => typeof id === 'string')
          .map(label)
          .join(', ')
      : '';
    return names ? `${message}: ${names}.` : `${message}.`;
  }
  return refusalMessage(error) ?? 'Could not reach the plan server.';
}

function DraftMessage({ text }: { readonly text: string }) {
  useEffect(() => announce(text), [text]);
  return <span>{text}</span>;
}

export function DraftNotice({
  draft,
  history,
}: {
  readonly draft: GanttDraft;
  readonly history: DraftHistory;
}) {
  const { server } = history;
  const rows = [...draft.changes, ...(draft.splits ?? [])];
  const expiry = rows.reduce(
    (first, row) =>
      row.expiresAt && row.status === 'OK' ? Math.min(first, Date.parse(row.expiresAt)) : first,
    Infinity,
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    const update = () => {
      const time = Date.now();
      setNow(time);
      if (time < expiry)
        timer = setTimeout(
          update,
          Math.min(2147483647, expiry - time > 60000 ? expiry - time - 60000 : expiry - time),
        );
    };
    let timer: ReturnType<typeof setTimeout>;
    update();
    return () => clearTimeout(timer);
  }, [expiry]);
  if (!server) return null;
  if (server.paused) return <DraftMessage text="Live updates paused. Reconnecting…" />;
  const past = detailsOf(server.error, 'planning.job_order.past');
  if (past) {
    const job = draft.changes.find((row) => row.jobOrderId === past.jobOrderId);
    return (
      <DraftMessage
        text={`Draft not synced. The setup start for ${job?.displayNumber ?? 'this job'} has passed. Move it to now or later, undo it or discard the change.`}
      />
    );
  }
  if (server.phase === 'failed' || server.phase === 'refused')
    return (
      <div className="text-sm">
        <DraftMessage
          text={`${server.phase === 'failed' ? 'Draft not synced.' : 'Plan not saved.'} ${failure(server.error, draft)}`}
        />
        {server.phase === 'refused' && canRenewAfterRefusal(draft, server.error) && (
          <Button variant="outline" onClick={server.retry}>
            Extend lock
          </Button>
        )}
        {server.phase === 'failed' &&
          server.retryWrite &&
          !hasErrorCode(server.error, 'planning.draft_stale') && (
            <Button variant="outline" onClick={server.retry}>
              Retry autosave
            </Button>
          )}
        <Button variant="outline" onClick={server.reload}>
          Reload draft
        </Button>
        {server.phase === 'failed' && ' Reload replaces local changes.'}
      </div>
    );
  if (server.phase === 'writing') return <DraftMessage text="Saving draft…" />;
  if (server.phase === 'loading') return <DraftMessage text="Loading draft…" />;
  if (server.phase === 'saving') return <DraftMessage text="Saving changes…" />;
  const transfer = rows.some((change) => change.heldByOther) && (
    <p>
      Another planner holds a reservation. Wait for its release or discard the affected changes
      before saving.
    </p>
  );
  const expired =
    expiry <= now || rows.some((change) => change.status === 'LOCK_LOST' && !change.heldByOther);
  if (expiry - now <= 60000 || expired)
    return (
      <div className="text-sm">
        {transfer}
        <DraftMessage
          text={
            expired ? 'Order lock expired or lost.' : 'Order lock expires in less than a minute.'
          }
        />
        <Button variant="outline" onClick={server.retry}>
          Extend lock
        </Button>
      </div>
    );
  if (transfer) return transfer;
  if (server.confirmation && server.timeZone) {
    const { revision, placements } = server.confirmation;
    const zone = server.timeZone;
    const at = (instant: string) => formatPlantDateTime(instant, zone, { zoneName: 'auto' });
    return (
      <details className="text-sm">
        <summary>
          Saved times for revision {revision} ({placements.length})
        </summary>
        <ul className="max-h-48 overflow-auto">
          {placements.map((row) => (
            <li key={row.jobOrderId}>
              {row.displayNumber}: setup {at(row.setupStartAt)}, run {at(row.runStartAt)}, end{' '}
              {at(row.endAt)} ({zone})
            </li>
          ))}
        </ul>
      </details>
    );
  }
  return null;
}
