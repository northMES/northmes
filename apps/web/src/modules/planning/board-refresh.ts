// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
export interface Change {
  readonly cursor: string;
  readonly changedJobOrderIds: readonly string[] | null;
}

/** Follow the event cursor through the plant's authenticated HTTP client. A failed read leaves
 * the cursor where it was, so the next request also covers events missed during the outage. */
export function watchBoard(
  read: (after?: string) => Promise<Change>,
  current: () => {
    loaded: ReadonlySet<string> | undefined;
    refresh: (ids: Change['changedJobOrderIds']) => void;
    expires?: Map<string, number> | undefined;
    partial?: boolean;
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
    const change = await read(cursor).catch(() => undefined);
    if (stopped) return;
    if (!change && connected) {
      connected = false;
      connectionChanged?.(false);
    }
    if (change) {
      cursor = change.cursor;
      const ids = change.changedJobOrderIds;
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
          const { loaded, refresh, partial } = current();
          if (loaded) {
            if (reconnect || ids === null) refresh(null);
            else {
              const affected = ids.filter((id) => partial || loaded.has(id));
              if (affected.length || expired.length) refresh([...new Set([...affected, ...expired])]);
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
