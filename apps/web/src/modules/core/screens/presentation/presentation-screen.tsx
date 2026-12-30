// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { Skeleton } from '../../../../ui/primitives/skeleton.tsx';
import { noAccessState } from '../../no-access.tsx';
import { useCompanyVariables, usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';

const permission = 'core.settings:manage';

export function PresentationScreen() {
  const variables = useCompanyVariables();
  const company = variables.companyId !== undefined;
  const title = company ? 'Company formats' : 'Plant formats';
  const places = usePlaces();
  const viewer = useViewer();
  const place = company
    ? (places.company?.name ?? 'this company')
    : (places.plant?.name ?? 'this plant');
  const denied = viewer.loaded && !viewer.can(permission);
  let state: PageState = { status: 'loading' };
  if (denied) {
    state = noAccessState(title, permission, place, company ? 'a company admin' : 'a plant admin');
  } else if (viewer.error) {
    state = {
      status: 'error',
      title: 'Could not load permissions',
      error: viewer.error,
      onRetry: viewer.retry,
    };
  }
  return (
    <PageFrame title={denied ? `No access to ${title}` : title} state={state}>
      {state.status === 'loading' && <Skeleton className="h-64 rounded-xl" />}
    </PageFrame>
  );
}
