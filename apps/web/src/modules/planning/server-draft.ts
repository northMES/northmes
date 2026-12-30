// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { breakSoftLock } from '@northmes/planning-contracts';
import { detailsOf, hasErrorCode } from '../../ui/lib/graphql-errors.ts';
import type { PlanningBreakSoftLockMutationVariables } from './break-soft-lock.graphql.ts';
import type {
  PlanningCommitScheduleChangesMutation,
  PlanningCommitScheduleChangesMutationVariables,
} from './commit-schedule-changes.graphql.ts';
import type { GanttSnapshot } from './gantt-data.ts';
import { emptyDraft, type GanttDraft } from './gantt-draft.ts';
import type { PlanningMyDraftQuery } from './my-draft.graphql.ts';
import { createDraftStore } from './planning-draft.tsx';
import type { PlanningReplaceDraftMutationVariables } from './replace-draft.graphql.ts';

type Saved = PlanningMyDraftQuery['planningMyDraft'];
type Commit = PlanningCommitScheduleChangesMutation['planningCommitScheduleChanges'];
type Confirmation = {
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

/** Reservation ownership is independent of whether the job version is still current. */
function transferredJobs(previous: GanttDraft, draft: GanttDraft) {
  const owned = new Set(previous.changes.filter((row) => row.holderIsMe).map((row) => row.orderId));
  return draft.changes
    .filter((row) => row.heldByOther && owned.has(row.orderId))
    .map((row) => (row.displayNumber === row.jobOrderId ? 'a draft job' : row.displayNumber));
}

function restored(saved: Saved, previous: GanttDraft): GanttDraft {
  const before = new Map(previous.changes.map((change) => [change.jobOrderId, change]));
  return {
    runs: [],
    changes: saved.changes.map((row) => {
      const local = before.get(row.jobOrderId);
      return {
        reason: 'moved',
        ...local,
        displayNumber: row.displayNumber ?? local?.displayNumber ?? row.jobOrderId,
        jobOrderId: row.jobOrderId,
        orderId: row.productionOrderId,
        equipment: row.equipmentId,
        equipmentId: row.equipmentId,
        baseVersion: row.baseVersion,
        setupS: row.plannedSetupS,
        runS: row.plannedRunS,
        status: row.status,
        expiresAt: row.expiresAt ?? null,
        holderId: row.holderId ?? null,
        heldByOther: row.heldByOther,
        holderIsMe: row.holderIsMe,
        to: {
          setupStartMs: Date.parse(row.setupStartAt),
          runStartMs: Date.parse(row.runStartAt),
          endMs: Date.parse(row.endAt),
        },
      };
    }),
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
    changes: next.changes.map((change) => {
      const baseVersion = bases.get(change.jobOrderId) ?? jobs.get(change.jobOrderId)?.version;
      const equipmentId = change.equipmentId ?? machines.get(change.equipment);
      if (baseVersion === undefined || !equipmentId) throw new Error('Missing job or machine.');
      return { ...change, baseVersion, equipmentId };
    }),
  };
}

function movesOf(draft: GanttDraft) {
  return JSON.stringify(
    draft.changes.map(({ jobOrderId, equipmentId, baseVersion, to }) => ({
      jobOrderId,
      equipmentId,
      baseVersion,
      setupStartAt: new Date(to.setupStartMs).toISOString(),
    })),
  );
}

type Phase = 'loading' | 'ready' | 'writing' | 'saving' | 'failed' | 'refused';
export type ServerDraft = ReturnType<typeof createServerDraft>;

/** One writer per authenticated plant client, shared across both timeline routes. */
export function createServerDraft(api: Transport, plant = '') {
  const history = createDraftStore();
  const current = () => history.get(plant).draft;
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
  // A read can finish after the board unmounts and before Gantt subscribes.
  let compared = state.draft;
  const publish = (phase: Phase, error?: unknown, retryWrite = false) => {
    state = snapshot(phase, error, retryWrite);
    for (const listener of listeners) listener();
  };
  const editable = () =>
    state.phase === 'ready' || state.phase === 'writing' || state.phase === 'refused';
  // Keep the latest full replacement while a request is in flight. A response for an
  // intermediate action advances the version but never replaces the planner's later edits.
  let generation = 0;
  async function write() {
    confirmation = undefined;
    generation++;
    if (state.phase === 'writing') return publish('writing');
    if (version === undefined) return;
    publish('writing');
    for (;;) {
      const sent = current();
      try {
        const saved = await api.replace({ version, moves: movesOf(sent) });
        version = saved.version;
        if (current() !== sent) continue;
        history.accept(plant, restored(saved, sent), false);
        publish('ready');
        return;
      } catch (error) {
        const past = detailsOf(error, 'planning.job_order.past');
        if (!past) return publish('failed', error, true);
        // A refused replacement leaves the version intact. Send a queued correction
        // or removal, but keep unrelated edits local until the planner fixes the move.
        if (current() !== sent) {
          const before = sent.changes.find((row) => row.jobOrderId === past.jobOrderId);
          const after = current().changes.find((row) => row.jobOrderId === past.jobOrderId);
          if (
            !after ||
            after.equipmentId !== before?.equipmentId ||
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
      if (state.phase !== 'ready') return [];
      const jobs = transferredJobs(compared, state.draft);
      compared = state.draft;
      return jobs;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    view(plan: GanttSnapshot) {
      const jobs = jobsOf(plan);
      const machines = new Map(plan.equipment.map((machine) => [machine.id, machine.code]));
      return {
        runs: [],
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
    async load(force = false) {
      if (
        state.phase === 'writing' ||
        (state.phase === 'loading' && version !== undefined && !force) ||
        state.phase === 'saving' ||
        (!force && (state.phase === 'failed' || state.phase === 'refused'))
      )
        return;
      const request = ++generation;
      if (force) publish('loading');
      try {
        const saved = await api.read();
        if (request !== generation) return;
        const reset = force || version !== saved.version;
        if (reset) confirmation = undefined;
        history.accept(plant, restored(saved, reset ? emptyDraft : current()), reset);
        version = saved.version;
        publish('ready');
      } catch (error) {
        if (request === generation) publish('failed', error);
      }
    },
    async set(next: GanttDraft, plan: GanttSnapshot) {
      if (!editable()) return;
      try {
        history.set(plant, identify(next, current(), plan));
        await write();
      } catch (error) {
        publish('failed', error);
      }
    },
    async rebase(jobOrderId: string, plan: GanttSnapshot) {
      if (state.phase !== 'ready' && state.phase !== 'refused') return;
      // Reapply replaces undo history. Keep it until the elapsed move is corrected.
      if (hasErrorCode(state.error, 'planning.job_order.past')) return;
      const draft = current();
      const row = draft.changes.find((change) => change.jobOrderId === jobOrderId);
      if (row?.status !== 'STALE') return;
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
        job.version === row.baseVersion
      ) {
        publish('failed', 'reapply-unavailable');
        return;
      }
      const baseVersion = job.version;
      history.accept(
        plant,
        {
          ...draft,
          changes: draft.changes.map((change) =>
            change === row ? { ...row, baseVersion } : change,
          ),
        },
        true,
      );
      return write();
    },
    step(direction: 'undo' | 'redo') {
      if (!editable() || !history[direction](plant)) return false;
      void write();
      return true;
    },
    clear() {
      if (!editable()) return;
      history.clear(plant);
      return write();
    },
    retry() {
      if (version !== undefined && (state.retryWrite || state.phase === 'ready')) return write();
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
    async save(reason?: string) {
      if (
        version === undefined ||
        !current().changes.length ||
        hasErrorCode(state.error, 'planning.job_order.past') ||
        (state.phase !== 'ready' && state.phase !== 'refused')
      )
        return false;
      generation++;
      const review = detailsOf(state.error, 'planning.confirm_conflicts')?.review;
      publish('saving');
      try {
        const saved = await api.commit({
          version,
          ...(reason && { reason }),
          ...(typeof review === 'string' && { review }),
        });
        version = saved.version;
        const names = new Map(
          current().changes.map((change) => [change.jobOrderId, change.displayNumber]),
        );
        confirmation =
          saved.revision && saved.placements?.length
            ? {
                revision: saved.revision,
                placements: saved.placements.map((placement) => ({
                  ...placement,
                  displayNumber: names.get(placement.jobOrderId) ?? placement.jobOrderId,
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
