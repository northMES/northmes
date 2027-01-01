// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  MachineJobsDocument as MachineJobs,
  type MachineJobsQuery,
  type MachineJobsQueryVariables,
} from './machine-jobs.graphql.gen.ts';

if (false) {
  gql`
    query MachineJobs($equipmentId:ID!, $after:String) {
      planningJobOrders(equipmentId:$equipmentId, first:50, after:$after) {
        edges { node { id productionOrderId displayNumber name quantity status setupStartAt endAt } }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
