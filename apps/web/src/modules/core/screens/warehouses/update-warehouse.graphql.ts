// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreUpdateWarehouseDocument as CoreUpdateWarehouse,
  type CoreUpdateWarehouseMutation,
  type CoreUpdateWarehouseMutationVariables,
} from './update-warehouse.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreUpdateWarehouse($input: CoreUpdateWarehouseInput!) {
      coreUpdateWarehouse(input: $input) { id version }
    }
  `;
}
