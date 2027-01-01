// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Link, Outlet, useSearch } from '@tanstack/react-router';
import { useContext } from 'react';
import { ExamplePlant } from '../../../../example-plant.ts';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';

/** Keep live queries and editors unmounted when someone follows a preview link. */
export function PreviewGuard() {
  const { preview, ...live } = useSearch({ strict: false });
  if (useContext(ExamplePlant) || preview === undefined) return <Outlet />;
  return <PreviewUnavailable live={live} />;
}

export function PreviewUnavailable({ live }: { live?: Record<string, unknown> }) {
  return (
    <PageFrame
      title="Preview unavailable"
      state={{
        status: 'empty',
        title: live ? 'This plant has no preview data' : 'This preview link is invalid',
        description: 'If you continue, you will be working with live records.',
        action: (
          <Link
            to="."
            search={live ?? {}}
            className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center text-link underline"
          >
            Open live data
          </Link>
        ),
      }}
    >
      {null}
    </PageFrame>
  );
}
