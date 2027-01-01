// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { dateFormat, hourCycle, numberFormat } from '@northmes/contracts/format';
import type { NorthmesClientAuth } from '@northmes/web-sdk';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { z } from 'zod';
import { localPlantSlug } from '../ui/lib/plant-address.ts';

// The HTTP filter currently sends the message from passwordChangeRequired()
// without the domain code. Other 403s must leave the session intact.
const passwordRequired = z.union([
  z.object({ errorCode: z.literal('core.password_change_required') }),
  z.object({
    statusCode: z.literal(403),
    message: z.literal(
      'You signed in with a temporary password. Choose a new password to continue.',
    ),
  }),
]);

const plantFormats = z.object({
  id: z.string().min(1),
  examples: z.boolean().optional(),
  slug: z.string(),
  timeZone: z.string().nullable(),
  presentation: z.object({ dateFormat, hourCycle, numberFormat }),
});

type Formats = z.infer<typeof plantFormats>;
interface Visit {
  address: string;
  verified?: Formats;
  candidate?: Formats;
  failed: boolean;
  refused?: boolean;
  mismatch?: boolean;
}

export function usePlantFormats(
  plant: string,
  plantId: string | undefined,
  directoryReady: boolean,
  auth: Required<NorthmesClientAuth>,
  apiUrl: string,
  fetch: typeof globalThis.fetch,
) {
  const [visit, setVisit] = useState<Visit>({ address: plant, failed: false });
  const [revision, resetDirectoryTimeout] = useReducer((n: number) => n + 1, 0);
  const retry = useRef<(() => void) | undefined>(undefined);
  const reconnect = useCallback(() => {
    // Two reconnects can arrive before the next render. Supersede the interrupted
    // request immediately, including when it is still renewing the token.
    retry.current?.();
    resetDirectoryTimeout();
  }, []);
  const [directoryTimedOut, setDirectoryTimedOut] = useState(false);
  useEffect(() => {
    setDirectoryTimedOut(false);
    if (directoryReady) return;
    const timeout = setTimeout(() => setDirectoryTimedOut(true), 10000);
    return () => clearTimeout(timeout);
  }, [directoryReady, plant, revision]);
  // The directory and modules load in parallel. Only the directory binds the local slug
  // in the modules response to the company in the URL.
  if (visit.address !== plant) {
    setVisit({ address: plant, failed: false });
  } else if (directoryReady && plantId && visit.candidate) {
    if (visit.candidate.id === plantId) {
      setVisit({ address: plant, verified: visit.candidate, failed: false });
    } else {
      setVisit({ address: plant, verified: visit.verified, failed: true, mismatch: true });
    }
  } else if (directoryReady && visit.verified && visit.verified.id !== plantId && !visit.mismatch) {
    // A company page can update the directory independently of a modules read.
    setVisit({ ...visit, failed: true, mismatch: true });
  }

  useEffect(() => {
    let active: AbortController | undefined;
    function fail(signal: AbortSignal, refused = false) {
      if (signal.aborted) return;
      setVisit((previous) =>
        previous.address === plant
          ? {
              ...previous,
              candidate: undefined,
              failed: true,
              refused,
              mismatch: !!previous.mismatch || (refused && !!previous.verified),
            }
          : previous,
      );
    }
    async function read(signal: AbortSignal) {
      const jwt = await auth.token();
      if (signal.aborted) return;
      if (!jwt) return auth.onUnauthenticated();
      const url = `${apiUrl.replace(/\/+$/, '')}/api/v1/web/modules?plant=${encodeURIComponent(plant)}`;
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${jwt}` },
        cache: 'no-store',
        signal,
      });
      if (signal.aborted) return;
      if (response.status === 401) return auth.onUnauthenticated();
      if (response.status === 403) {
        const refusal = passwordRequired.safeParse(await response.json().catch(() => undefined));
        if (!signal.aborted && refusal.success) return auth.onPasswordChangeRequired();
        return fail(signal, true);
      }
      if (response.status === 400 || response.status === 404) return fail(signal, true);
      if (!response.ok) return fail(signal);
      const result = z.object({ plant: plantFormats }).parse(await response.json());
      if (signal.aborted) return;
      const candidate = result.plant;
      setVisit((previous) => {
        if (previous.address !== plant) return previous;
        if (candidate.slug !== localPlantSlug(plant))
          return { ...previous, candidate: undefined, mismatch: true, failed: true };
        // A contradictory response pauses edits even before the directory
        // returns. Only matching both reads above can clear this lock.
        const changed = !!previous.verified && previous.verified.id !== candidate.id;
        return { ...previous, candidate, mismatch: !!previous.mismatch || changed };
      });
    }
    function refresh() {
      active?.abort();
      setVisit((previous) =>
        previous.failed || previous.candidate
          ? { ...previous, candidate: undefined, failed: false, refused: false }
          : previous,
      );
      const request = new AbortController();
      active = request;
      const { signal } = request;
      const timeout = setTimeout(() => {
        fail(signal);
        request.abort();
      }, 10000);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
      void read(signal)
        .catch(() => fail(signal))
        .finally(() => clearTimeout(timeout));
    }
    retry.current = refresh;
    refresh();
    return () => {
      retry.current = undefined;
      active?.abort();
    };
  }, [plant, auth, apiUrl, fetch]);
  // Keep the previous editor mounted but locked while the two reads disagree,
  // including when the new directory arrives before the new formats.
  const formats = visit.verified;
  const changed = plantId !== undefined && formats !== undefined && formats.id !== plantId;
  return {
    formats,
    failed:
      visit.failed ||
      changed ||
      (!directoryReady && directoryTimedOut) ||
      (!!formats && directoryReady && !plantId && !!visit.candidate),
    refused: visit.refused,
    mismatch: !!visit.mismatch || changed,
    missingFromDirectory: plantId === undefined && visit.candidate !== undefined,
    reconnect,
  };
}
