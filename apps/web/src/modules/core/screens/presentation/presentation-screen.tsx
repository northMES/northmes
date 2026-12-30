// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { savePresentationSettings } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { Skeleton } from '../../../../ui/primitives/skeleton.tsx';
import { noAccessState } from '../../no-access.tsx';
import { useCompanyVariables, usePlaces } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import type { Changes } from './presentation-fields.tsx';
import { PresentationForm } from './presentation-form.tsx';
import { CorePresentationSettings } from './presentation-settings.graphql.ts';
import { CoreSavePresentationSettings } from './save-presentation-settings.graphql.ts';

const permission = savePresentationSettings.permission;

export function PresentationScreen() {
  const variables = useCompanyVariables();
  const company = variables.companyId !== undefined;
  const title = company ? 'Company formats' : 'Plant formats';
  const places = usePlaces();
  const viewer = useViewer();
  const { plant } = useShell();
  const { data, error, refetch } = useQuery(CorePresentationSettings, {
    variables,
    skip: !viewer.can(permission),
    fetchPolicy: 'network-only',
  });
  const [mutate] = useMutation(CoreSavePresentationSettings);
  const client = useApolloClient();

  // A refetch error on the page query would unmount the draft and its reason.
  async function reload() {
    const result = await client.query({
      query: CorePresentationSettings,
      variables,
      fetchPolicy: 'no-cache',
    });
    if (!result.data) throw new Error('Missing formats');
    return result.data.corePresentationSettings;
  }

  async function save(changes: Changes, reason: string, version: number) {
    const input = savePresentationSettings.fields.parse({
      ...variables,
      company,
      version,
      changes: JSON.stringify(changes),
      reason,
    });
    const result = await mutate({ variables: { input } });
    if (!result.data) throw new Error('Missing saved formats');
    return result.data.coreSavePresentationSettings;
  }
  const place = company
    ? (places.company?.name ?? 'this company')
    : (places.plant?.name ?? 'this plant');
  const denied = (viewer.loaded && !viewer.can(permission)) || isForbidden(error);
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
  } else if (error) {
    state = { status: 'error', title: 'Could not load formats', error, onRetry: () => refetch() };
  } else if (data && viewer.can(permission)) state = { status: 'ready' };
  return (
    <PageFrame title={denied ? `No access to ${title}` : title} state={state}>
      {state.status === 'loading' && <Skeleton className="h-64 rounded-xl" />}
      {state.status === 'ready' && data && (
        <PresentationForm
          key={variables.companyId ?? plant}
          place={place}
          company={company}
          initial={data.corePresentationSettings}
          save={save}
          reload={reload}
        />
      )}
    </PageFrame>
  );
}
