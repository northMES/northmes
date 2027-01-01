// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useShell } from '@northmes/web-sdk';
import { useContext } from 'react';
import { ExamplePlant } from '../../example-plant.ts';
import { PlantAccessContext } from '../../plant-access.ts';
import type { PlanningCustomerOrderLinesQuery } from './customer-lines.graphql.ts';
import type { PlanningCustomerOrderQuery } from './customer-order.graphql.ts';

export type SavedLine =
  PlanningCustomerOrderLinesQuery['planningCustomerOrderLines']['edges'][number]['node'];
export type SavedHeader = NonNullable<PlanningCustomerOrderQuery['planningCustomerOrder']>;

export function useCustomerAccess() {
  const { plant } = useShell();
  const examples = useContext(ExamplePlant);
  const access = useContext(PlantAccessContext);
  if (!access) throw new Error('Customer orders need a verified plant.');
  const can = (permission: string) => access.permissions?.has(permission) === true;
  const companyCan = (permission: string) => access.companyPermissions?.has(permission) === true;
  const buyers = can('core.customer:read');
  const articles = can('core.article:read');
  const create = companyCan('planning.customerOrder:create');
  const production = can('planning.productionOrder:read');
  return {
    ...access,
    plant,
    can,
    companyCan,
    buyers,
    articles,
    production,
    source: examples ? { source: 'plant' } : {},
    createHeader: create && buyers && articles,
    addLine: create && articles,
    editHeader: companyCan('planning.customerOrder:update') && buyers,
    assign: companyCan('planning.customerOrder:assign'),
    supply:
      production &&
      articles &&
      can('planning.productionOrder:update') &&
      can('planning.customerOrder:supply'),
  };
}
