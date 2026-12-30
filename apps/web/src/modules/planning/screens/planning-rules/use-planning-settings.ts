// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { planningSettings } from '@northmes/planning-contracts';
import {
  effectivePlanningRules,
  type PlanningRuleDefinition,
  planningRuleDefinitions,
} from '../../planning-rules.ts';
import type { PlanningRulesChange } from '../../planning-rules-store.ts';
import { PlanningSaveSettings } from '../../planning-save-settings.graphql.ts';
import { PlanningSettings, type PlanningSettingsQuery } from '../../planning-settings.graphql.ts';

function decode(rule: PlanningRuleDefinition, text: string) {
  if (rule.kind === 'number') return Number(text);
  return rule.options?.find((option) => String(option.value) === text)?.value ?? text;
}

/** The API sends decimal text in stored units, including seconds for lock expiry. */
export function formSettings(data: PlanningSettingsQuery['planningSettings'], plant: string) {
  const inherited: Record<string, unknown> = {};
  const own: Record<string, unknown> = {};
  for (const item of data.rules) {
    const rule = planningRuleDefinitions.find((candidate) => candidate.key === item.key);
    if (!rule) continue;
    if (item.companyValue != null) inherited[rule.key] = decode(rule, item.companyValue);
    if (item.source === 'plant' && item.value != null) own[rule.key] = decode(rule, item.value);
  }
  const company = planningSettings.parse(inherited);
  const rules = effectivePlanningRules(
    { company, plants: { [plant]: planningSettings.parse(own) } },
    plant,
  );
  return { company, rules, version: data.plantVersion };
}

export function usePlanningSettings(plant: string) {
  const client = useApolloClient();
  const query = useQuery(PlanningSettings, { fetchPolicy: 'network-only' });
  const [mutate] = useMutation(PlanningSaveSettings);

  async function save(change: PlanningRulesChange, reason: string, version: number) {
    const { data } = await mutate({
      variables: { input: { company: false, changes: JSON.stringify(change), version, reason } },
    });
    if (!data) throw new Error('Missing saved planning settings');
    return formSettings(data.planningSaveSettings, plant);
  }

  // A failed reload must leave the edited form mounted, including the reason.
  async function reload() {
    const { data } = await client.query({ query: PlanningSettings, fetchPolicy: 'no-cache' });
    if (!data) throw new Error('Missing planning settings');
    return formSettings(data.planningSettings, plant);
  }
  return { query, save, reload };
}
