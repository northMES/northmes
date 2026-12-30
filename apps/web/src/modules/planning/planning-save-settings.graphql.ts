// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningSaveSettingsDocument as PlanningSaveSettings,
  type PlanningSaveSettingsMutation,
  type PlanningSaveSettingsMutationVariables,
} from './planning-save-settings.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningSaveSettings($input: PlanningSaveSettingsInput!) {
      planningSaveSettings(input: $input) {
        companyVersion
        plantVersion
        rules { key value source companyValue }
      }
    }
  `;
}
