// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { dateFormat, hourCycle, numberFormat } from '@northmes/contracts/format';
import type { NorthmesClientAuth } from '@northmes/web-sdk';
import { useEffect, useReducer, useState } from 'react';
import { z } from 'zod';
import { localPlantSlug } from '../ui/lib/plant-address.ts';

const passwordRequired = z.object({ errorCode: z.literal('core.password_change_required') });

const plantFormats = z.object({
  id: z.string().min(1),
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
  const [revision, reconnect] = useReducer((n: number) => n + 1, 0);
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
  }

  useEffect(() => {
    let active: AbortController | undefined;
    function fail(signal: AbortSignal) {
      if (signal.aborted) return;
      setVisit((previous) =>
        previous.address === plant ? { ...previous, candidate: undefined, failed: true } : previous,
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
        const refusal = passwordRequired.safeParse(await response.json());
        if (!signal.aborted && refusal.success) return auth.onPasswordChangeRequired();
        return fail(signal);
      }
      if (!response.ok) return fail(signal);
      const result = z.object({ plant: plantFormats }).parse(await response.json());
      if (result.plant.slug !== localPlantSlug(plant)) return fail(signal);
      if (!signal.aborted)
        setVisit((previous) =>
          previous.address === plant ? { ...previous, candidate: result.plant } : previous,
        );
    }
    function refresh() {
      active?.abort();
      setVisit((previous) =>
        previous.failed || previous.candidate
          ? { ...previous, candidate: undefined, failed: false }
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
    refresh();
    window.addEventListener('online', refresh);
    return () => {
      active?.abort();
      window.removeEventListener('online', refresh);
    };
  }, [plant, auth, apiUrl, fetch, revision]);
  const formats = visit.verified?.id === plantId ? visit.verified : undefined;
  const changed = plantId !== undefined && visit.verified !== undefined && !formats;
  return {
    formats,
    failed: visit.failed || changed || (!directoryReady && directoryTimedOut),
    mismatch: visit.mismatch || changed,
    reconnect,
  };
}
