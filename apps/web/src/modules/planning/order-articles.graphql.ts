// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { OrderArticlesDocument as OrderArticles } from './order-articles.graphql.gen.ts';

if (false) {
  gql`query OrderArticles($search:String,$after:String,$before:String){
    coreArticles(search:$search,after:$after,before:$before){
      pageInfo{hasPreviousPage startCursor hasNextPage endCursor} edges{node{id code name stockUnit}}
    }
  }`;
}
