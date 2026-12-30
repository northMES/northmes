// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { TimelineUnplacedDocument as TimelineUnplaced } from './timeline-unplaced.graphql.gen.ts';

if (false) {
  gql`
    query TimelineUnplaced($first:Int! = 100,$after:String) {
      planningUnplacedJobOrders(first:$first,after:$after) {
        pageInfo { endCursor hasNextPage }
        edges { node { id productionOrderId } }
      }
    }
  `;
}
