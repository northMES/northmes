// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningWorkloadDocument as PlanningWorkload,
  type PlanningWorkloadQuery,
  type PlanningWorkloadQueryVariables,
} from './planning-workload.graphql.gen.ts';

if (false) {
  gql`
    query PlanningWorkload($from: DateTime!, $to: DateTime!, $equipmentIds:[ID!]) {
      planningWorkload(from: $from, to: $to, bucket: "productionDay", equipmentIds:$equipmentIds) {
        equipmentId equipment label availableS loadedS setupS runS freeS utilizationPermille overloadS
      }
    }
  `;
}
