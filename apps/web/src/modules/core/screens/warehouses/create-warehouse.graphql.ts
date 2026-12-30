// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCreateWarehouseDocument as CoreCreateWarehouse,
  type CoreCreateWarehouseMutation,
  type CoreCreateWarehouseMutationVariables,
} from './create-warehouse.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreCreateWarehouse($input: CoreCreateWarehouseInput!) {
      coreCreateWarehouse(input: $input) { id version code name plantId }
    }
  `;
}
