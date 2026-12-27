// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreAddOperationEquipmentDocument as CoreAddOperationEquipment,
  type CoreAddOperationEquipmentMutation,
  type CoreAddOperationEquipmentMutationVariables,
} from './add-operation-equipment.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreAddOperationEquipment($input: CoreAddOperationEquipmentInput!) {
      coreAddOperationEquipment(input: $input) { id }
    }
  `;
}
