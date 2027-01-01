// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useEffect } from 'react';
import { announceWhileVisible } from './announce.ts';

/** Withdraw queued and spoken feedback when the view changes or leaves. */
export function useVisibleAnnouncement(
  message: string | undefined,
  priority: 'polite' | 'assertive' = 'polite',
) {
  useEffect(() => {
    if (message) return announceWhileVisible(message, priority);
  }, [message, priority]);
}
