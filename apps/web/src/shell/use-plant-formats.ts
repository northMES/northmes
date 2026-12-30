// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { dateFormat, hourCycle, numberFormat } from '@northmes/contracts/format';
import type { NorthmesClientAuth } from '@northmes/web-sdk';
import { useEffect, useReducer, useState } from 'react';
import { z } from 'zod';
import { localPlantSlug } from '../ui/lib/plant-address.ts';

const passwordRequired = z.object({ errorCode: z.literal('core.password_change_required') });

const plantFormats = z.object({
  id: z.string(),
  slug: z.string(),
  timeZone: z.string().nullable(),
  presentation: z.object({ dateFormat, hourCycle, numberFormat }),
});

export function usePlantFormats(
  plant: string,
  auth: Required<NorthmesClientAuth>,
  apiUrl: string,
  fetch: typeof globalThis.fetch,
) {
  const [visit, setVisit] = useState<{ address: string; formats?: z.infer<typeof plantFormats> }>();
  const [revision, reconnect] = useReducer((n: number) => n + 1, 0);
  if (visit && visit.address !== plant) setVisit(undefined);

  useEffect(() => {
    let active: AbortController | undefined;
    function fallback(signal: AbortSignal) {
      if (signal.aborted) return;
      // Only a first read needs defaults. A failed refresh keeps the last successful read.
      setVisit((previous) => previous ?? { address: plant });
    }
    async function read(signal: AbortSignal) {
      // Transport failures use the same fallback as an interrupted modules request.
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
        return fallback(signal);
      }
      if (!response.ok) return fallback(signal);
      const result = z.object({ plant: plantFormats }).parse(await response.json());
      if (result.plant.slug !== localPlantSlug(plant)) return fallback(signal);
      if (!signal.aborted) setVisit({ address: plant, formats: result.plant });
    }
    function refresh() {
      active?.abort();
      const request = new AbortController();
      active = request;
      const { signal } = request;
      const timeout = setTimeout(() => {
        fallback(signal);
        request.abort();
      }, 10000);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
      void read(signal)
        .catch(() => fallback(signal))
        .finally(() => clearTimeout(timeout));
    }
    refresh();
    window.addEventListener('online', refresh);
    return () => {
      active?.abort();
      window.removeEventListener('online', refresh);
    };
  }, [plant, auth, apiUrl, fetch, revision]);
  return { formats: visit?.formats, pending: visit === undefined, reconnect };
}
