// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient } from '@apollo/client/react';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasErrorCode } from '../../ui/lib/graphql-errors.ts';
import { PlantFormatsPending } from '../../ui/lib/plant-formats-pending.ts';
import { connectionProbe, ReconnectContext } from '../../ui/lib/reconnect.ts';
import { PlanningBoardChanges } from './board-changes.graphql.ts';
import { type BoardRange, type boardRefresh, watchBoard } from './board-refresh.ts';

const BoardChangeContext = createContext<ReturnType<typeof boardRefresh> | undefined>(undefined);
export const BoardChangeProvider = BoardChangeContext.Provider;

export async function readChanges(
  client: ReturnType<typeof useApolloClient>,
  after?: string,
  range?: BoardRange,
) {
  try {
    return await readPage(client, after, range);
  } catch (error) {
    if (!after || !hasErrorCode(error, 'planning.board.unknown_cursor')) throw error;
    // The replacement cursor skips an unknown interval. Invalidate all loaded rows.
    const { cursor } = await readPage(client);
    return { cursor, changedJobOrderIds: null };
  }
}

async function readPage(
  client: ReturnType<typeof useApolloClient>,
  after?: string,
  range?: BoardRange,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const { data } = await Promise.race([
      client.query({
        query: PlanningBoardChanges,
        variables: { after: after ?? null, ...(range && { from: range.from, to: range.to }) },
        context: {
          queryDeduplication: false,
          fetchOptions: { ...connectionProbe, signal: controller.signal },
        },
        fetchPolicy: 'no-cache',
      }),
      new Promise<never>((_, reject) =>
        controller.signal.addEventListener(
          'abort',
          () => reject(new Error('Board change read timed out.')),
          { once: true },
        ),
      ),
    ]);
    if (!data) throw new Error('Missing board changes.');
    return data.planningBoardChanges;
  } finally {
    clearTimeout(timeout);
  }
}

export function useBoardRefresh(
  initialCursor: string,
  loaded: ReadonlySet<string> | undefined,
  refresh: () => void,
  expires?: Map<string, number>,
  isPartial?: () => boolean,
  reconcileDraft?: () => void,
) {
  const client = useApolloClient();
  const changes = useContext(BoardChangeContext);
  const reconnect = useContext(ReconnectContext);
  const [connected, setConnected] = useState(true);
  const paused = useContext(PlantFormatsPending);
  const current = useRef({ loaded, refresh, expires, isPartial, reconcileDraft, paused });
  useLayoutEffect(() => {
    current.current = { loaded, refresh, expires, isPartial, reconcileDraft, paused };
  }, [loaded, refresh, expires, isPartial, reconcileDraft, paused]);
  const enabled = loaded !== undefined;
  // Keep polling while paused so recovery can trigger verification. Coalesce
  // missed changes into one full read on this board only. A replacement plant
  // mounts a new board and never inherits the old cursor or draft.
  const deferred = useRef<{ cursor?: string; reconcile: boolean }>({ reconcile: false });
  useEffect(() => {
    if (paused || !enabled) return;
    const { cursor, reconcile } = deferred.current;
    deferred.current = { reconcile: false };
    if (cursor !== undefined) {
      changes?.publish(null, cursor);
      current.current.refresh();
    }
    if (reconcile) current.current.reconcileDraft?.();
  }, [paused, enabled, changes]);
  useEffect(() => {
    if (!enabled) return;
    return watchBoard(
      (after, range) => readChanges(client, after, range),
      () => ({
        ...current.current,
        hasApplied: changes?.hasApplied,
        advance: changes?.advance,
        range: changes?.range?.(),
        partial: current.current.isPartial?.() ?? false,
        reconcileDraft() {
          if (current.current.paused) deferred.current.reconcile = true;
          else current.current.reconcileDraft?.();
        },
        refresh(ids, cursor) {
          if (current.current.paused) {
            deferred.current.cursor = cursor;
            return;
          }
          changes?.publish(ids, cursor);
          current.current.refresh();
        },
      }),
      initialCursor,
      (online) => {
        setConnected(online);
        if (online) reconnect?.();
      },
    );
  }, [client, enabled, initialCursor, changes, reconnect]);
  return connected;
}
