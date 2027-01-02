// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  OrderMaterialLinesDocument as OrderMaterialLines,
  type OrderMaterialLinesQuery,
} from './order-material-lines.graphql.gen.ts';

if (false) {
  gql`
    query OrderMaterialLines($operationId:ID!, $after:String, $before:String){
      planningOrderMaterialLines(operationId:$operationId,after:$after,before:$before){
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
        edges { node { id articleId articleCode sourceWarehouseId warehouseCode quantity stockUnit note } }
      }
    }
  `;
}
