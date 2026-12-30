// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { MaterialChoicesDocument as MaterialChoices } from './material-choices.graphql.gen.ts';

if (false) {
  gql`
    query MaterialChoices($article:String!, $warehouse:String!){
      coreArticles(first:100,search:$article){edges{node{id code name}} pageInfo{hasNextPage}}
      coreWarehouses(first:100,search:$warehouse){edges{node{id code name}} pageInfo{hasNextPage}}
    }
  `;
}
