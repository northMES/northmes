// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRestoreWarehouseDocument as CoreRestoreWarehouse,
  type CoreRestoreWarehouseMutation,
  type CoreRestoreWarehouseMutationVariables,
} from './restore-warehouse.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreRestoreWarehouse($input: CoreRestoreWarehouseInput!) {
      coreRestoreWarehouse(input: $input) { id version }
    }
  `;
}
