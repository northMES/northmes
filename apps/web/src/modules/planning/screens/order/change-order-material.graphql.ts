// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { ChangeOrderMaterialDocument as ChangeOrderMaterial } from './change-order-material.graphql.gen.ts';

if (false) {
  gql`
    mutation ChangeOrderMaterial($input:PlanningChangeOrderMaterialInput!){
      planningChangeOrderMaterial(input:$input){id version}
    }
  `;
}
