// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { OrderBuyersDocument as OrderBuyers } from './order-buyers.graphql.gen.ts';

if (false) {
  gql`query OrderBuyers($search:String,$after:String,$before:String){
    coreCustomers(search:$search,after:$after,before:$before){
      pageInfo{hasPreviousPage startCursor hasNextPage endCursor} edges{node{id code name}}
    }
  }`;
}
