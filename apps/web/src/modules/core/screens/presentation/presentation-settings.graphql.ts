// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CorePresentationSettingsDocument as CorePresentationSettings,
  type CorePresentationSettingsQuery,
  type CorePresentationSettingsQueryVariables,
} from './presentation-settings.graphql.gen.ts';

if (false) {
  gql`
    query CorePresentationSettings($companyId: ID) {
      corePresentationSettings(companyId: $companyId) {
        companyVersion
        plantVersion
        rules { key source value companyValue }
      }
    }
  `;
}
