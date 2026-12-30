// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
export interface Change {
  readonly cursor: string;
  readonly changedJobOrderIds: readonly string[] | null;
  readonly outsideProductionOrderIds?: readonly string[] | null;
}

export interface BoardRange {
  readonly from: string;
  readonly to: string;
  readonly hasJob: (id: string) => boolean;
  readonly hasOrder: (id: string) => boolean;
}

/** One queue per mounted plant, even when a new frame replaces its polling cursor. */
export function frameRefresh() {
  type Read = () => Promise<unknown>;
  let queued: Read | undefined;
  let pending: Promise<void> | undefined;

  async function drain() {
    try {
      while (queued) {
        const read = queued;
        queued = undefined;
        try {
          await read();
        } catch (error) {
          // A newer invalidation still requires a read after a failed request.
          if (!queued) throw error;
        }
      }
    } finally {
      pending = undefined;
    }
  }
  return (read: Read) => {
    queued = read;
    if (pending) return pending;
    const batch = Promise.withResolvers<void>();
    pending = batch.promise;
    void drain().then(batch.resolve, batch.reject);
    return batch.promise;
  };
}

/** Draft actions and polling share the same refresh callback. Local saves and
 * transfers have no ID list, so read their delta from the last applied cursor. */
export function boardRefresh(
  initial: string,
  read: (after: string) => Promise<Change>,
  apply: (ids: Change['changedJobOrderIds']) => void | Promise<void>,
  range?: () => BoardRange | undefined,
) {
  let cursor = initial;
  let localAnchor: string | undefined;
  let needsFrame = false;
  let published: Change | undefined;
  let reading = 0;
  const skipped: { after: string; next: string }[] = [];
  const needsReload = () => needsFrame || skipped.length > 0;
  function advance(after: string, next: string) {
    // Cursors are opaque. Only follow a page that starts at the applied revision.
    // Moving it during a local read would make the read look superseded.
    if (published) return;
    if (reading) {
      skipped.push({ after, next });
      return;
    }
    if (cursor === after || cursor === next) {
      cursor = next;
      localAnchor = undefined;
      needsFrame = false;
    } else if (after !== localAnchor) {
      // A local page and a poll from the same anchor can end at different events.
      // Once polling continues past that fork, one local page might not reach Save.
      // Keep the local cursor and reload the frame for the pending or next action.
      needsFrame = true;
    }
  }
  return {
    range,
    hasApplied: (revision: string) => cursor === revision,
    advance,
    publish(changedJobOrderIds: Change['changedJobOrderIds'], cursor: string) {
      skipped.length = 0;
      published = { changedJobOrderIds, cursor };
    },
    async refresh() {
      if (published) {
        const change = published;
        published = undefined;
        cursor = change.cursor;
        localAnchor = undefined;
        needsFrame = false;
        return apply(change.changedJobOrderIds);
      }
      if (needsReload()) {
        return apply(null);
      }
      const after = cursor;
      let change: Change | undefined;
      reading++;
      try {
        change = await read(after).catch(() => undefined);
        // A delayed poll can advance the cursor without including this Save.
        // Wait for a fresh frame instead of applying an out-of-order delta.
        if (cursor !== after) return apply(null);
        if (change) {
          localAnchor = after;
          cursor = change.cursor;
        }
      } finally {
        reading--;
        if (!reading) {
          for (const page of skipped) advance(page.after, page.next);
          skipped.length = 0;
        }
      }
      // A skip during this read can reveal that its page ends before the local change.
      const ids = change?.changedJobOrderIds;
      return apply(!needsReload() && ids?.length ? ids : null);
    },
  };
}

/** Follow the event cursor through the plant's authenticated HTTP client. A failed read leaves
 * the cursor where it was, so the next request also covers events missed during the outage. */
export function watchBoard(
  read: (after?: string, range?: BoardRange) => Promise<Change>,
  current: () => {
    loaded: ReadonlySet<string> | undefined;
    refresh: (ids: Change['changedJobOrderIds'], cursor: string) => void;
    expires?: Map<string, number> | undefined;
    partial?: boolean;
    range?: BoardRange | undefined;
    hasApplied?: ((revision: string) => boolean) | undefined;
    advance?: ((after: string, next: string) => void) | undefined;
    reconcileDraft?: (() => void) | undefined;
  },
  initialCursor?: string,
  connectionChanged?: (connected: boolean) => void,
) {
  // The frame is read before the first row request. Starting later could miss a concurrent save.
  let cursor = initialCursor;
  let stopped = false;
  let connected = true;
  let poll: ReturnType<typeof setTimeout>;
  let pending: ReturnType<typeof setTimeout> | undefined;

  async function next() {
    const range = connected ? current().range : undefined;
    const change = await (range ? read(cursor, range) : read(cursor)).catch(() => undefined);
    if (stopped) return;
    if (!change && connected) {
      connected = false;
      connectionChanged?.(false);
    }
    if (change) {
      const after = cursor;
      const repeated = after === change.cursor;
      cursor = change.cursor;
      const ids = repeated && change.changedJobOrderIds !== null ? [] : change.changedJobOrderIds;
      const { expires } = current();
      const expired: string[] = [];
      if (expires?.size) {
        const now = Date.now();
        for (const [id, until] of expires)
          if (until <= now) {
            expires.delete(id);
            expired.push(id);
          }
      }
      const reconnect = !connected;
      if (reconnect || expired.length || ids?.length !== 0) {
        pending = setTimeout(() => {
          const {
            loaded,
            refresh,
            partial,
            hasApplied,
            advance,
            reconcileDraft,
            range: active,
          } = current();
          if (loaded) {
            if (reconnect || ids === null) {
              refresh(null, change.cursor);
              reconcileDraft?.();
            } else {
              // A new range, even with identical bounds, can have different loaded orders.
              const outside = change.outsideProductionOrderIds;
              if (
                range &&
                active === range &&
                !expired.length &&
                outside?.length &&
                !ids.some(range.hasJob) &&
                !outside.some(range.hasOrder)
              ) {
                if (after !== undefined) advance?.(after, change.cursor);
                reconcileDraft?.();
                return;
              }
              const affected = ids.filter((id) => partial || loaded.has(id));
              if (affected.length || expired.length) {
                // A local command may have refreshed the board without reading a transfer.
                const pendingIds = hasApplied?.(change.cursor)
                  ? expired
                  : [...affected, ...expired];
                if (pendingIds.length) refresh([...new Set(pendingIds)], change.cursor);
                reconcileDraft?.();
              }
            }
          }
          if (reconnect) {
            connected = true;
            connectionChanged?.(true);
          }
        }, 250);
      }
    }
    poll = setTimeout(() => void next(), 1000);
  }
  void next();
  return () => {
    stopped = true;
    clearTimeout(poll);
    clearTimeout(pending);
  };
}
