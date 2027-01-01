// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  DashboardMachinesDocument as DashboardMachines,
  type DashboardMachinesQuery,
  type DashboardMachinesQueryVariables,
} from './dashboard-machines.graphql.gen.ts';

if (false) {
  gql`
    query DashboardMachines {
      coreEquipmentList(first: 10) {
        totalCount
        edges { node { id code name isPlannable } }
      }
      plannable: coreEquipmentList(first: 1, isPlannable: true) { totalCount }
      excluded: coreEquipmentList(first: 1, isPlannable: false) { totalCount }
    }
  `;
}
