// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { planningSettings, resolvePlanningSettings } from '@northmes/planning-contracts';
import type { BoardFieldLists } from '../../board-fields.ts';
import { PlanningSaveSettings } from '../../planning-save-settings.graphql.ts';
import { PlanningSettings, type PlanningSettingsQuery } from '../../planning-settings.graphql.ts';

export interface OwnLists {
  readonly block: readonly string[] | null;
  readonly hover: readonly string[] | null;
}

export interface BoardSettings {
  readonly company: BoardFieldLists;
  readonly own: OwnLists;
  readonly version: number;
}

export function boardSettings(data: PlanningSettingsQuery['planningSettings']): BoardSettings {
  const company: Record<string, unknown> = {};
  const plant: Record<string, unknown> = {};
  for (const { key, value, companyValue, source } of data.rules) {
    if (key !== 'boardBlockFields' && key !== 'boardHoverFields') continue;
    if (companyValue != null) company[key] = JSON.parse(companyValue);
    if (source === 'plant' && value != null) plant[key] = JSON.parse(value);
  }
  const { values } = resolvePlanningSettings(planningSettings.parse(company), {});
  const own = planningSettings.parse(plant);
  return {
    version: data.plantVersion,
    company: { block: values.boardBlockFields, hover: values.boardHoverFields },
    own: { block: own.boardBlockFields ?? null, hover: own.boardHoverFields ?? null },
  };
}

export function boardChanges(saved: OwnLists, own: OwnLists) {
  const block = JSON.stringify(saved.block) !== JSON.stringify(own.block);
  const hover = JSON.stringify(saved.hover) !== JSON.stringify(own.hover);
  if (!block && !hover) return undefined;
  return JSON.stringify({
    boardBlockFields: block ? own.block : undefined,
    boardHoverFields: hover ? own.hover : undefined,
  });
}

export function useBoardSettings() {
  const client = useApolloClient();
  const query = useQuery(PlanningSettings, { fetchPolicy: 'network-only' });
  const [mutate] = useMutation(PlanningSaveSettings);

  async function save(version: number, changes: string, reason: string) {
    const { data } = await mutate({
      variables: { input: { company: false, version, changes, reason } },
    });
    if (!data) throw new Error('Missing saved board fields');
    return boardSettings(data.planningSaveSettings);
  }

  async function reload() {
    const { data } = await client.query({ query: PlanningSettings, fetchPolicy: 'no-cache' });
    if (!data) throw new Error('Missing board fields');
    return boardSettings(data.planningSettings);
  }
  return { query, save, reload };
}
