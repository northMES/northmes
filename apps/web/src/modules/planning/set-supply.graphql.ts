// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningSetProductionOrderDemandDocument as PlanningSetProductionOrderDemand } from './set-supply.graphql.gen.ts';

if (false) {
  gql`mutation PlanningSetProductionOrderDemand($input:PlanningSetProductionOrderDemandInput!){planningSetProductionOrderDemand(input:$input){id version}}`;
}
