// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreSavePresentationSettingsDocument as CoreSavePresentationSettings,
  type CoreSavePresentationSettingsMutation,
  type CoreSavePresentationSettingsMutationVariables,
} from './save-presentation-settings.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreSavePresentationSettings($input: CoreSavePresentationSettingsInput!) {
      coreSavePresentationSettings(input: $input) {
        companyVersion
        plantVersion
        rules { key source value companyValue }
      }
    }
  `;
}
