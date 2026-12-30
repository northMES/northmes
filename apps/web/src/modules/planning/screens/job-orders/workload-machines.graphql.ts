// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { WorkloadMachinesDocument as WorkloadMachines } from './workload-machines.graphql.gen.ts';

if (false) {
  gql`
    query WorkloadMachines($after: String) {
      coreEquipmentList(isPlannable: true, first: 25, after: $after) {
        edges { node { id code } }
        pageInfo { endCursor hasNextPage }
      }
    }
  `;
}
