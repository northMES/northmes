// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime, type Presentation } from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { announce } from '../../ui/lib/announce.ts';
import { isBrowserZone } from '../../ui/lib/browser-zone.ts';
import type { GanttSnapshot } from './gantt-data.ts';
import { type DraftSplit, draftChangeCount, emptyDraft, type GanttDraft } from './gantt-draft.ts';
import type { Confirmation, ServerDraft } from './server-draft.ts';

export function savedTimeFormatter(formats: Presentation, timeZone: string) {
  const plant = { ...formats, timeZone };
  const local = isBrowserZone(timeZone);
  return (instant: string | number) =>
    formatPlantDateTime(instant, plant, { zoneName: local ? 'auto' : 'always' });
}

export function saveAnnouncement(
  count: number,
  placements: Confirmation['placements'],
  zone: string | undefined,
  formats: Presentation,
) {
  const saved = `${count === 1 ? '1 change' : `${count} changes`} saved.`;
  const first = placements[0];
  if (!first || !zone) return saved;
  const at = savedTimeFormatter(formats, zone);
  let setup = Date.parse(first.setupStartAt);
  let end = Date.parse(first.endAt);
  if (placements.length === 1) {
    return `${saved} Setup ${at(setup)}, run ${at(first.runStartAt)}, end ${at(end)} (${zone}).`;
  }
  for (const row of placements) {
    setup = Math.min(setup, Date.parse(row.setupStartAt));
    end = Math.max(end, Date.parse(row.endAt));
  }
  return `${saved} Earliest setup ${at(setup)}, latest end ${at(end)} (${zone}). See Saved times for details.`;
}

interface DraftSnapshot {
  readonly draft: GanttDraft;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

const initial: DraftSnapshot = { draft: emptyDraft, canUndo: false, canRedo: false };

/**
 * The undo and redo stacks for each plant. The example and server timelines use separate stores.
 */
export interface DraftStore {
  readonly accept: (plant: string, draft: GanttDraft, reset: boolean) => void;
  readonly rememberJobNumbers: (plant: string, numbers: ReadonlyMap<string, string>) => void;
  readonly get: (plant: string) => DraftSnapshot;
  readonly set: (plant: string, draft: GanttDraft) => void;
  readonly undo: (plant: string) => boolean;
  readonly redo: (plant: string) => boolean;
  /** After Save succeeds or the planner confirms Discard draft. */
  readonly clear: (plant: string) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

function withJobNumbers(draft: GanttDraft, numbers: ReadonlyMap<string, string>): GanttDraft {
  let changed = false;
  function withNumber<T extends { jobOrderId: string; displayNumber: string }>(row: T) {
    const displayNumber = numbers.get(row.jobOrderId);
    if (!displayNumber || displayNumber === row.displayNumber) return row;
    changed = true;
    return { ...row, displayNumber };
  }
  const changes = draft.changes.map(withNumber);
  const splits = draft.splits?.map(withNumber);
  return changed ? { ...draft, changes, splits } : draft;
}

/** A store of drafts that lives as long as the router that creates it. */
export function createDraftStore(): DraftStore {
  const drafts = new Map<
    string,
    { current: DraftSnapshot; undo: GanttDraft[]; redo: GanttDraft[] }
  >();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const step = (plant: string, direction: 'undo' | 'redo') => {
    const history = drafts.get(plant);
    if (!history) return false;
    const next = history[direction].pop();
    if (!next) return false;
    history[direction === 'undo' ? 'redo' : 'undo'].push(history.current.draft);
    history.current = {
      draft: next,
      canUndo: history.undo.length > 0,
      canRedo: history.redo.length > 0,
    };
    notify();
    return true;
  };
  return {
    accept(plant, draft, reset) {
      const history = reset ? undefined : drafts.get(plant);
      if (history) history.current = { ...history.current, draft };
      else drafts.set(plant, { current: { ...initial, draft }, undo: [], redo: [] });
      notify();
    },
    rememberJobNumbers(plant, numbers) {
      const history = drafts.get(plant);
      if (!history) return;
      const draft = withJobNumbers(history.current.draft, numbers);
      if (draft === history.current.draft) return;
      // A discarded job may be absent from the next step but present further back.
      history.current = { ...history.current, draft };
      history.undo = history.undo.map((entry) => withJobNumbers(entry, numbers));
      history.redo = history.redo.map((entry) => withJobNumbers(entry, numbers));
      notify();
    },
    get: (plant) => drafts.get(plant)?.current ?? initial,
    undo: (plant) => step(plant, 'undo'),
    redo: (plant) => step(plant, 'redo'),
    clear: (plant) => {
      if (drafts.delete(plant)) notify();
    },
    set: (plant, draft) => {
      const history = drafts.get(plant) ?? { current: initial, undo: [], redo: [] };
      if (draft === history.current.draft) return;
      history.undo.push(history.current.draft);
      history.current = { draft, canUndo: true, canRedo: false };
      history.redo = [];
      drafts.set(plant, history);
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const DraftStoreContext = createContext<DraftStore | undefined>(undefined);
export interface ReservationTarget {
  readonly productionOrderId: string;
  readonly number: string;
  readonly expectedHolderId: string;
  readonly holder: string;
  readonly takenAt: string | undefined;
  readonly timeZone: string;
  readonly expectedReservationId: string;
  readonly anchor: HTMLElement;
}

export const PlantDraftContext = createContext<
  | {
      session: ServerDraft | undefined;
      connected: boolean;
      canSave: boolean;
      setOperationLocked?: (input: {
        operationId: string;
        expectedVersion: number;
        locked: boolean;
      }) => Promise<void>;
      requestTransfer?: (target: ReservationTarget) => void;
      refresh: () => Promise<void>;
    }
  | undefined
>(undefined);

/** The planning routes' draft store, which every planning page under it shares. */
export function PlanningDraftProvider({
  store,
  children,
}: {
  readonly store: DraftStore;
  readonly children: ReactNode;
}) {
  return <DraftStoreContext.Provider value={store}>{children}</DraftStoreContext.Provider>;
}

export interface DraftHistory {
  readonly canEdit: boolean;
  readonly server?: {
    paused?: boolean;
    phase: ReturnType<ServerDraft['get']>['phase'];
    error: unknown;
    canSave: boolean;
    save: (reason?: string) => Promise<boolean>;
    backToDraft: () => void;
    retry: () => void;
    retryWrite?: boolean;
    confirmation?: ReturnType<ServerDraft['get']>['confirmation'];
    refreshedSave?: boolean;
    timeZone?: string;
    rebase?: (id: string, reviewed?: DraftSplit) => void;
    reload: () => void;
  };
  readonly undo: (() => void) | undefined;
  readonly redo: (() => void) | undefined;
  readonly clear: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => boolean;
}

/**
 * The planner's draft at the current plant and the function that replaces it. Under the planning
 * routes every page shares one draft per plant; a page rendered without them keeps its own.
 */
export function usePlanningDraft(
  plan?: GanttSnapshot,
  ready = true,
): readonly [GanttDraft, (draft: GanttDraft) => void, DraftHistory] {
  const [local] = useState(createDraftStore);
  const live = useContext(PlantDraftContext);
  const session = live?.session;
  const [refreshedRevision, setRefreshedRevision] = useState<string>();
  const shared = useContext(DraftStoreContext);
  const store = live ? local : (shared ?? local);
  const { plant } = useShell();
  const formats = usePresentation();
  const state = useSyncExternalStore(
    session?.subscribe ?? store.subscribe,
    session?.get ?? (() => store.get(plant)),
  );
  const { canUndo, canRedo } = state;
  const draft = useMemo(
    () => (session && plan ? session.view(plan) : state.draft),
    [session, plan, state],
  );
  useLayoutEffect(() => {
    if (session && plan) session.rememberJobNumbers(state.draft, draft);
  }, [session, plan, state.draft, draft]);
  const phase = session?.get().phase ?? 'ready';
  const canEdit =
    ready &&
    (!live ||
      (live.connected &&
        !!session &&
        (phase === 'ready' || phase === 'writing' || phase === 'refused')));
  const setDraft = useCallback(
    (next: GanttDraft) => {
      if (!canEdit) return;
      if (!live) store.set(plant, next);
      else if (plan && draft !== next) void session?.set(next, plan);
    },
    [store, plant, live, plan, draft, session, canEdit],
  );
  const step = (direction: 'undo' | 'redo') => {
    if (!(session ? session.step(direction) : store[direction](plant))) {
      announce(`Nothing to ${direction}.`);
      return;
    }
    const count = draftChangeCount(session?.get().draft ?? store.get(plant).draft);
    announce(
      `${direction === 'undo' ? 'Undone' : 'Redone'}. ${count === 1 ? '1 change' : `${count} changes`} in your draft.`,
    );
  };
  return [
    draft,
    setDraft,
    {
      canEdit,
      ...(live && {
        server: {
          paused: !live.connected,
          confirmation: session?.get().confirmation,
          refreshedSave:
            refreshedRevision !== undefined &&
            refreshedRevision === session?.get().confirmation?.revision,
          ...(plan && { timeZone: plan.plant.timeZone }),
          phase,
          error: session?.get().error,
          // The drawer explains missing permission separately from a pending refresh.
          canSave: !!session && live.canSave,
          save: async (reason?: string) => {
            if (!canEdit || !live.canSave || !session || !(await session.save(reason)))
              return false;
            const confirmation = session.get().confirmation;
            const placements = confirmation?.placements;
            const count = draft.splits?.length
              ? draftChangeCount(draft)
              : (placements?.length ?? draft.changes.length);
            // Polling can refresh other jobs during the mutation. Only this read
            // marks the saved revision as applied, without delaying the announcement.
            void live.refresh().then(() => {
              if (confirmation && session.get().confirmation === confirmation)
                setRefreshedRevision(confirmation.revision);
            });
            announce(saveAnnouncement(count, placements ?? [], plan?.plant.timeZone, formats));
            return true;
          },
          backToDraft: () => session?.backToDraft(),
          retry: () => void session?.retry(),
          retryWrite: !!session?.get().retryWrite,
          ...(canEdit &&
            phase !== 'writing' &&
            plan &&
            session && {
              rebase: (id: string, reviewed?: DraftSplit) =>
                void session.rebase(id, plan, reviewed),
            }),
          reload: () => {
            void session?.load(true);
            live.refresh();
          },
        },
      }),
      undo: canUndo && canEdit ? () => step('undo') : undefined,
      redo: canRedo && canEdit ? () => step('redo') : undefined,
      clear: () => {
        if (canEdit) return session ? session.clear() : store.clear(plant);
      },
      onKeyDown(event) {
        const grid = event.currentTarget;
        const target = event.target as HTMLElement;
        if (
          !canEdit ||
          event.defaultPrevented ||
          event.altKey ||
          event.ctrlKey === event.metaKey ||
          event.key.toLowerCase() !== 'z' ||
          !grid.contains(target) ||
          target.closest('input, textarea, [contenteditable]')
        )
          return false;
        event.preventDefault();
        event.stopPropagation();
        step(event.shiftKey ? 'redo' : 'undo');
        // Undo can remove the focused run or move a block off screen. Keep the next
        // shortcut in the grid unless the planner has moved focus elsewhere.
        requestAnimationFrame(() => {
          if (!grid.isConnected) return;
          if (!target.isConnected && document.activeElement === document.body) {
            grid
              .querySelector<HTMLElement>(
                '[data-row-id][tabindex="0"], [data-board-focus][tabindex="0"]',
              )
              ?.focus();
          } else if (
            document.activeElement === target &&
            target.matches('[data-block], [data-job-order]')
          ) {
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
        });
        return true;
      },
    },
  ];
}
