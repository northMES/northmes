// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreArchiveWarehouseDocument as CoreArchiveWarehouse,
  type CoreArchiveWarehouseMutation,
  type CoreArchiveWarehouseMutationVariables,
} from './archive-warehouse.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreArchiveWarehouse($input: CoreArchiveWarehouseInput!) {
      coreArchiveWarehouse(input: $input) { id version }
    }
  `;
}
