// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useEffect } from 'react';
import { announceWhileVisible } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import type { Viewer } from '../../use-viewer.ts';

export function DashboardPermissionStatus({ viewer }: { viewer: Viewer }) {
  const message = viewer.error ? 'Could not load widget permissions.' : 'Loading widgets…';
  useEffect(() => announceWhileVisible(message), [message]);
  if (!viewer.error) return <p aria-busy="true">{message}</p>;
  return (
    <div>
      {message} <Button onClick={() => void viewer.retry().catch(() => {})}>Try again</Button>
    </div>
  );
}
