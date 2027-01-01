// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CustomerSupplyCandidatesDocument as CustomerSupplyCandidates } from './order-candidates.graphql.gen.ts';

if (false) {
  gql`query CustomerSupplyCandidates($search:String,$after:String,$before:String){
    planningProductionOrderList(search:$search,after:$after,before:$before){
      pageInfo{hasPreviousPage startCursor hasNextPage endCursor}
      edges{node{id version number quantity stockUnit article{id}}}
    }
  }`;
}
