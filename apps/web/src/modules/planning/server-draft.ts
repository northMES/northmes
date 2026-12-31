// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { breakSoftLock } from '@northmes/planning-contracts';
import { detailsOf, hasErrorCode, isForbidden } from '../../ui/lib/graphql-errors.ts';
import type { PlanningBreakSoftLockMutationVariables } from './break-soft-lock.graphql.ts';
import type {
  PlanningCommitScheduleChangesMutation,
  PlanningCommitScheduleChangesMutationVariables,
} from './commit-schedule-changes.graphql.ts';
import type { GanttSnapshot } from './gantt-data.ts';
import type { DraftSplit, DraftStatus, GanttDraft } from './gantt-draft.ts';
import type { PlanningMyDraftQuery } from './my-draft.graphql.ts';
import { createDraftStore } from './planning-draft.tsx';
import type { PlanningReplaceDraftMutationVariables } from './replace-draft.graphql.ts';
import { remainingQuantity } from './split-quantity.ts';

type Saved = PlanningMyDraftQuery['planningMyDraft'];
type Commit = PlanningCommitScheduleChangesMutation['planningCommitScheduleChanges'];
export type Confirmation = {
  revision: string;
  placements: readonly (Commit['placements'][number] & { displayNumber: string })[];
};
interface Transport {
  currentJob?(
    orderId: string,
    jobOrderId: string,
  ): Promise<{ version: number; status: string } | undefined>;
  read(): Promise<Saved>;
  transfer?(input: PlanningBreakSoftLockMutationVariables['input']): Promise<Saved>;
  replace(input: PlanningReplaceDraftMutationVariables['input']): Promise<Saved>;
  commit(
    input: PlanningCommitScheduleChangesMutationVariables['input'],
  ): Promise<Pick<Saved, 'version'> & Partial<Pick<Commit, 'revision' | 'placements'>>>;
}

function reservationRows(draft: GanttDraft) {
  return [...draft.changes, ...(draft.splits ?? [])];
}

export function canRenewAfterRefusal(draft: GanttDraft, error: unknown) {
  return (
    !hasErrorCode(error, 'planning.draft_stale') &&
    !hasErrorCode(error, 'planning.job_order.past') &&
    reservationRows(draft).some((row) => row.status === 'LOCK_LOST' && !row.heldByOther)
  );
}

/** Reservation ownership is independent of whether the job version is still current. */
function transferredJobs(previous: GanttDraft, draft: GanttDraft) {
  const owned = new Set(
    reservationRows(previous)
      .filter((row) => row.holderIsMe)
      .map((row) => row.orderId),
  );
  return reservationRows(draft)
    .filter((row) => row.heldByOther && owned.has(row.orderId))
    .map((row) => row.displayNumber);
}

type Reservation = Pick<Saved['changes'][number], keyof DraftStatus>;

function reservationOf({
  status,
  expiresAt,
  holderId,
  heldByOther,
  holderIsMe,
  takenAt,
  holderName,
  changedByName,
  operationLocked,
}: Reservation): Reservation {
  return {
    status,
    expiresAt,
    holderId,
    heldByOther,
    holderIsMe,
    takenAt,
    holderName,
    changedByName,
    operationLocked,
  };
}

function withoutNames<T>(row: T) {
  return { ...row, holderName: null, changedByName: null };
}

function accessDenied(error: unknown) {
  return isForbidden(error) || hasErrorCode(error, 'core.forbidden');
}

/** A refused save or failed write still owns its local moves and version. */
function reconcile<T extends { jobOrderId: string; baseVersion?: number }>(
  local: readonly T[],
  rows: readonly (Reservation & { jobOrderId: string; baseVersion: number })[],
) {
  const byJob = new Map(rows.map((row) => [row.jobOrderId, row]));
  return local.map((change) => {
    const row = byJob.get(change.jobOrderId);
    if (!row) return withoutNames(change);
    const fields = reservationOf(row);
    // Status describes the version the server checked, which another tab may have rebased.
    if (row.baseVersion !== change.baseVersion) {
      const { status, ...ownership } = fields;
      return { ...change, ...ownership, changedByName: null };
    }
    return { ...change, ...fields };
  });
}

function restored(saved: Saved, previous: GanttDraft, reset = false): GanttDraft {
  const before = reset
    ? undefined
    : new Map(previous.changes.map((change) => [change.jobOrderId, change]));
  // A reload drops local edits, but surviving jobs keep their labels across a discard in another tab.
  const labels = new Map(
    reservationRows(previous).map((row) => [row.jobOrderId, row.displayNumber]),
  );
  const used = new Set(labels.values());
  let next = 1;
  function displayNumber(row: Saved['changes'][number] | Saved['splits'][number]) {
    const known = row.displayNumber ?? labels.get(row.jobOrderId);
    if (known) return known;
    while (used.has(`unavailable job ${next}`)) next++;
    return `unavailable job ${next++}`;
  }
  return {
    runs: [],
    changes: saved.changes.map((row) => {
      const local = before?.get(row.jobOrderId);
      return {
        reason: 'moved',
        ...local,
        displayNumber: displayNumber(row),
        jobOrderId: row.jobOrderId,
        orderId: row.productionOrderId,
        equipment: row.equipmentId,
        equipmentId: row.equipmentId,
        toolId: row.toolId,
        baseVersion: row.baseVersion,
        setupS: row.plannedSetupS,
        runS: row.plannedRunS,
        ...reservationOf(row),
        to: {
          setupStartMs: Date.parse(row.setupStartAt),
          runStartMs: Date.parse(row.runStartAt),
          endMs: Date.parse(row.endAt),
        },
      };
    }),
    splits: saved.splits.map((row) => ({
      jobOrderId: row.jobOrderId,
      newJobOrderId: row.newJobOrderId,
      orderId: row.productionOrderId,
      displayNumber: displayNumber(row),
      baseVersion: row.baseVersion,
      quantity: row.quantity.includes('.') ? row.quantity.replace(/\.?0+$/, '') : row.quantity,
      ...reservationOf(row),
    })),
  };
}

function splitView(split: DraftSplit, plan: GanttSnapshot): DraftSplit {
  if (split.status !== 'STALE' || split.operationLocked || split.heldByOther) return split;
  const order = plan.productionOrders.find((item) => item.id === split.orderId);
  const job = order?.jobOrders.find((item) => item.id === split.jobOrderId);
  if (
    job?.status !== 'planned' ||
    job.held ||
    !job.quantityText ||
    job.version === undefined ||
    job.version <= split.baseVersion
  )
    return split;
  const operation = order?.operations.find((item) => item.id === job.operationId);
  if (!operation) return split;
  if (operation.isLocked) return { ...split, operationLocked: true };
  return {
    ...split,
    review: {
      version: job.version,
      quantity: job.quantityText,
      remaining: remainingQuantity(job.quantityText, split.quantity),
    },
  };
}

function jobsOf(plan: GanttSnapshot) {
  return new Map(
    plan.productionOrders.flatMap((order) => order.jobOrders.map((job) => [job.id, job] as const)),
  );
}

/** A page may only have loaded some orders. Retain every other move in the replacement too. */
function identify(next: GanttDraft, current: GanttDraft, plan: GanttSnapshot): GanttDraft {
  const jobs = jobsOf(plan);
  const machines = new Map(plan.equipment.map((machine) => [machine.code, machine.id]));
  const bases = new Map(current.changes.map((change) => [change.jobOrderId, change.baseVersion]));
  return {
    runs: [],
    splits: (next.splits ?? []).map(({ review, ...split }) => split),
    changes: next.changes.map((change) => {
      const baseVersion = bases.get(change.jobOrderId) ?? jobs.get(change.jobOrderId)?.version;
      const equipmentId = change.equipmentId ?? machines.get(change.equipment);
      if (baseVersion === undefined || !equipmentId) throw new Error('Missing job or machine.');
      return { ...change, baseVersion, equipmentId };
    }),
  };
}

function movesOf(draft: GanttDraft, splits: string) {
  const rows = draft.changes.map(({ jobOrderId, equipmentId, toolId, baseVersion, to }) => ({
    jobOrderId,
    equipmentId,
    toolId,
    baseVersion,
    setupStartAt: new Date(to.setupStartMs).toISOString(),
  }));
  const moves = JSON.stringify(rows);
  // Both JSON strings contain only ASCII. Include escaping and reserve
  // 2 kB for the operation document and the rest of the request.
  if (JSON.stringify({ moves, splits }).length < 98000) return moves;
  // A fifth value of null clears a tool. A four-value row keeps the choice.
  return JSON.stringify(
    rows.map(({ jobOrderId, equipmentId, toolId, baseVersion, setupStartAt }) => [
      jobOrderId,
      equipmentId,
      baseVersion,
      setupStartAt,
      ...(toolId === undefined ? [] : [toolId]),
    ]),
  );
}

type Phase = 'loading' | 'ready' | 'writing' | 'saving' | 'failed' | 'refused';
export type ServerDraft = ReturnType<typeof createServerDraft>;

/** One writer per authenticated plant client, shared across both timeline routes. */
export function createServerDraft(api: Transport, plant = '') {
  const history = createDraftStore();
  const current = () => history.get(plant).draft;
  function clearNames() {
    const draft = current();
    history.accept(
      plant,
      {
        ...draft,
        changes: draft.changes.map(withoutNames),
        splits: (draft.splits ?? []).map(withoutNames),
      },
      false,
    );
  }
  function updateReservations(saved: Saved) {
    const draft = current();
    history.accept(
      plant,
      {
        ...draft,
        changes: reconcile(draft.changes, saved.changes),
        splits: reconcile(draft.splits ?? [], saved.splits),
      },
      false,
    );
  }
  let version: number | undefined;
  let confirmation: Confirmation | undefined;
  const listeners = new Set<() => void>();
  const snapshot = (phase: Phase, error?: unknown, retryWrite = false) => ({
    ...history.get(plant),
    phase,
    error,
    retryWrite,
    confirmation,
  });
  let state = snapshot('loading');
  // Two responses may arrive between subscriptions, or before the last queued edit finishes.
  const transfers: string[] = [];
  let observed = state.draft;
  function observe(draft: GanttDraft) {
    for (const job of transferredJobs(observed, draft)) transfers.push(job);
    observed = draft;
  }
  // The board already advanced its cursor. Keep the refresh pending until its read
  // completes, including when a new edit supersedes an in-flight read.
  let refreshPending = false;
  const settled = () =>
    state.phase === 'ready' || state.phase === 'refused' || state.phase === 'failed';
  // The frame only watches loaded jobs. A transferred order can be outside every page.
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 0;
  let failedRefresh = false;
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    if (!listeners.size || !settled()) return;
    if (retryDelay) {
      refreshTimer = setTimeout(() => void load(), retryDelay);
      return;
    }
    let first = Infinity;
    for (const row of reservationRows(state.draft)) {
      if (!row.heldByOther || !row.expiresAt) continue;
      const expiry = Date.parse(row.expiresAt);
      if (expiry < first) first = expiry;
    }
    if (!Number.isFinite(first)) return;
    // The server decides expiry. Allow for clock skew without spinning on a past timestamp.
    const delay = first - Date.now();
    refreshTimer = setTimeout(() => void load(), delay <= 0 ? 5000 : Math.min(delay, 2147483647));
  }
  const notify = (phase: Phase, error?: unknown, retryWrite = false) => {
    state = snapshot(phase, error, retryWrite);
    if (phase === 'ready') observe(state.draft);
    scheduleRefresh();
    for (const listener of listeners) listener();
    if (refreshPending && settled()) void read(false, true);
  };
  const publish = (phase: Phase, error?: unknown, retryWrite = false) => {
    if (accessDenied(error)) clearNames();
    notify(phase, error, retryWrite);
  };
  const editable = () =>
    state.phase === 'ready' || state.phase === 'writing' || state.phase === 'refused';
  let generation = 0;
  async function load(force = false) {
    if (
      state.phase === 'writing' ||
      state.phase === 'saving' ||
      (!force && state.phase === 'loading' && version !== undefined)
    ) {
      refreshPending = true;
      return;
    }
    return read(
      force,
      !force && !failedRefresh && (state.phase === 'failed' || state.phase === 'refused'),
    );
  }
  async function read(force: boolean, preserve: boolean) {
    const request = ++generation;
    clearTimeout(refreshTimer);
    if (force) {
      failedRefresh = false;
      retryDelay = 0;
    }
    refreshPending = !force && version !== undefined;
    if (force) publish('loading');
    try {
      const saved = await api.read();
      if (request !== generation) return;
      retryDelay = 0;
      failedRefresh = false;
      if (!force) refreshPending = false;
      if (preserve) {
        const draft = current();
        updateReservations(saved);
        observe(restored(saved, draft));
        // The write error is historical. The new read determines which names are visible.
        notify(state.phase, state.error, state.retryWrite);
        return;
      }
      const reset = force || version !== saved.version;
      if (reset) confirmation = undefined;
      history.accept(plant, restored(saved, current(), reset), reset);
      version = saved.version;
      publish('ready');
    } catch (error) {
      if (request !== generation) return;
      if (!force) refreshPending = false;
      if (!force) retryDelay = Math.min(30000, retryDelay ? retryDelay * 2 : 1000);
      if (!preserve || state.phase === 'ready') {
        failedRefresh = !force;
        publish('failed', error);
      } else if (accessDenied(error)) {
        clearNames();
        notify(state.phase, state.error, state.retryWrite);
      } else scheduleRefresh();
    }
  }
  // Keep the latest full replacement while a request is in flight. A response for an
  // intermediate action advances the version but never replaces the planner's later edits.
  async function write() {
    confirmation = undefined;
    generation++;
    if (state.phase === 'writing') return publish('writing');
    if (version === undefined) return;
    publish('writing');
    for (;;) {
      // Learning a job number changes the snapshot without queuing a new edit.
      const request = generation;
      const sent = current();
      try {
        const splits = (sent.splits ?? []).map(
          ({ jobOrderId, baseVersion, newJobOrderId, quantity }) => ({
            jobOrderId,
            baseVersion,
            newJobOrderId,
            quantity,
          }),
        );
        const encodedSplits = JSON.stringify(splits);
        const saved = await api.replace({
          version,
          moves: movesOf(sent, encodedSplits),
          splits: encodedSplits,
        });
        version = saved.version;
        if (request !== generation) {
          updateReservations(saved);
          observe(restored(saved, sent));
          continue;
        }
        history.accept(plant, restored(saved, current()), false);
        publish('ready');
        return;
      } catch (error) {
        const past = detailsOf(error, 'planning.job_order.past');
        if (!past) return publish('failed', error, true);
        // A refused replacement leaves the version intact. Send a queued correction
        // or removal, but keep unrelated edits local until the planner fixes the move.
        if (request !== generation) {
          const before = sent.changes.find((row) => row.jobOrderId === past.jobOrderId);
          const after = current().changes.find((row) => row.jobOrderId === past.jobOrderId);
          if (
            !after ||
            after.equipmentId !== before?.equipmentId ||
            after.toolId !== before?.toolId ||
            after.to.setupStartMs !== before?.to.setupStartMs
          )
            continue;
        }
        return publish('refused', error);
      }
    }
  }
  return {
    get: () => state,
    takeTransfers() {
      return transfers.splice(0);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) scheduleRefresh();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) clearTimeout(refreshTimer);
      };
    },
    // Only a committed view can supply numbers. Never copy its placements or split reviews.
    rememberJobNumbers(source: GanttDraft, view: GanttDraft) {
      if (source !== current()) return;
      const numbers = new Map(
        reservationRows(view).map((row) => [row.jobOrderId, row.displayNumber]),
      );
      let changed = false;
      function withNumber<T extends { jobOrderId: string; displayNumber: string }>(row: T) {
        const displayNumber = numbers.get(row.jobOrderId);
        if (!displayNumber || displayNumber === row.displayNumber) return row;
        changed = true;
        return { ...row, displayNumber };
      }
      const changes = source.changes.map(withNumber);
      const splits = source.splits?.map(withNumber);
      if (!changed) return;
      const draft = { ...source, changes, splits };
      history.accept(plant, draft, false);
      state = { ...state, draft };
      for (const listener of listeners) listener();
    },
    view(plan: GanttSnapshot) {
      const jobs = jobsOf(plan);
      const machines = new Map(plan.equipment.map((machine) => [machine.id, machine.code]));
      return {
        runs: [],
        splits: (current().splits ?? []).map((split) => ({
          ...splitView(split, plan),
          displayNumber: jobs.get(split.jobOrderId)?.displayNumber ?? split.displayNumber,
        })),
        changes: current().changes.map((change) => {
          const job = jobs.get(change.jobOrderId);
          return {
            ...change,
            displayNumber: job?.displayNumber ?? change.displayNumber,
            equipment: machines.get(change.equipmentId) ?? change.equipment,
            ...(job?.placement && { from: job.placement }),
          };
        }),
      };
    },
    load,
    async set(next: GanttDraft, plan: GanttSnapshot) {
      if (!editable()) return;
      try {
        history.set(plant, identify(next, current(), plan));
        await write();
      } catch (error) {
        publish('failed', error);
      }
    },
    async rebase(jobOrderId: string, plan: GanttSnapshot, reviewed?: DraftSplit) {
      if (state.phase !== 'ready' && state.phase !== 'refused') return;
      // Reapply replaces undo history. Keep it until the elapsed move is corrected.
      if (hasErrorCode(state.error, 'planning.job_order.past')) return;
      const draft = current();
      const split = draft.splits?.find((item) => item.jobOrderId === jobOrderId);
      const row = split ?? draft.changes.find((change) => change.jobOrderId === jobOrderId);
      if (row?.status !== 'STALE' || row.operationLocked || row.heldByOther) return;
      if (split) {
        const { review } = splitView(split, plan);
        if (
          !api.currentJob ||
          !review?.remaining ||
          reviewed?.review?.version !== review.version ||
          reviewed.review.quantity !== review.quantity ||
          reviewed.review.remaining !== review.remaining ||
          reviewed.jobOrderId !== jobOrderId ||
          reviewed.baseVersion !== split.baseVersion ||
          reviewed.newJobOrderId !== split.newJobOrderId ||
          reviewed.quantity !== split.quantity
        )
          return;
      } else if (reviewed) return;
      const request = ++generation;
      publish('loading');
      let job: { version?: number; status: string } | undefined;
      try {
        job = api.currentJob
          ? await api.currentJob(row.orderId, jobOrderId)
          : jobsOf(plan).get(jobOrderId);
      } catch (error) {
        if (request === generation) publish('failed', error);
        return;
      }
      if (request !== generation) return;
      if (
        job?.status !== 'planned' ||
        job.version === undefined ||
        job.version === row.baseVersion ||
        (split && job.version !== reviewed?.review?.version)
      ) {
        publish('failed', split ? 'split-review-changed' : 'reapply-unavailable');
        return;
      }
      const baseVersion = job.version;
      history.accept(
        plant,
        {
          ...draft,
          splits: (draft.splits ?? []).map((item) =>
            item === split ? { ...item, baseVersion } : item,
          ),
          changes: draft.changes.map((change) =>
            change === row ? { ...change, baseVersion } : change,
          ),
        },
        true,
      );
      return write();
    },
    step(direction: 'undo' | 'redo') {
      if (!editable() || !history[direction](plant)) return false;
      // History predates the latest permission check. Publish names only after the server confirms them.
      clearNames();
      void write();
      return true;
    },
    clear() {
      if (!editable()) return;
      history.clear(plant);
      return write();
    },
    retry() {
      if (version === undefined) return;
      if (
        state.retryWrite ||
        state.phase === 'ready' ||
        (state.phase === 'refused' && canRenewAfterRefusal(current(), state.error))
      )
        return write();
    },
    async transfer(target: Omit<PlanningBreakSoftLockMutationVariables['input'], 'version'>) {
      if (version === undefined || !api.transfer || state.phase !== 'ready') return false;
      const input = breakSoftLock.input.safeParse({ ...target, version });
      if (!input.success) return false;
      generation++;
      publish('saving');
      try {
        const saved = await api.transfer(input.data);
        version = saved.version;
        history.accept(plant, restored(saved, current()), false);
        publish('ready');
        return true;
      } catch (error) {
        publish('failed', error);
        return false;
      }
    },
    backToDraft() {
      if (state.phase === 'refused' && hasErrorCode(state.error, 'planning.confirm_conflicts'))
        publish('ready');
    },
    async save(reason?: string) {
      if (
        version === undefined ||
        (!current().changes.length && !current().splits?.length) ||
        hasErrorCode(state.error, 'planning.job_order.past') ||
        (state.phase !== 'ready' && state.phase !== 'refused')
      )
        return false;
      generation++;
      const review = detailsOf(state.error, 'planning.confirm_conflicts')?.review;
      publish('saving');
      try {
        const draft = current();
        const saved = await api.commit({
          version,
          ...(draft.splits?.length && { expectedSplitCount: draft.splits.length }),
          ...(reason && { reason }),
          ...(typeof review === 'string' && { review }),
        });
        version = saved.version;
        const names = new Map(
          [...draft.changes, ...(draft.splits ?? [])].map((change) => [
            change.jobOrderId,
            change.displayNumber,
          ]),
        );
        confirmation =
          saved.revision && saved.placements?.length
            ? {
                revision: saved.revision,
                placements: saved.placements.map((placement, index) => ({
                  ...placement,
                  displayNumber: names.get(placement.jobOrderId) ?? `Saved job ${index + 1}`,
                })),
              }
            : undefined;
        history.clear(plant);
        publish('ready');
        return true;
      } catch (error) {
        publish('refused', error);
        return false;
      }
    },
  };
}
