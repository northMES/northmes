// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  OrderMaterialsDocument as OrderMaterials,
  type OrderMaterialsQuery,
} from './order-materials.graphql.gen.ts';

if (false) {
  gql`
    query OrderMaterials($orderId:ID!, $after:String, $before:String){
      planningOrderMaterials(orderId:$orderId,after:$after,before:$before){
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
        edges { node {
          id version displayNumber editable hasMaterials
          lines(first:25,preview:true){id articleId articleCode sourceWarehouseId warehouseCode quantity stockUnit note}
        } }
      }
    }
  `;
}
