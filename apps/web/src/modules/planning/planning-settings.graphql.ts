// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningSettingsDocument as PlanningSettings,
  type PlanningSettingsQuery,
  type PlanningSettingsQueryVariables,
} from './planning-settings.graphql.gen.ts';

if (false) {
  gql`
    query PlanningSettings {
      planningSettings {
        companyVersion
        plantVersion
        rules { key value source companyValue }
      }
    }
  `;
}
