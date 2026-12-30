// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreDataLanguageSettingsDocument as CoreDataLanguageSettings,
  type CoreDataLanguageSettingsQuery,
  type CoreDataLanguageSettingsQueryVariables,
} from './data-language-settings.graphql.gen.ts';

if (false) {
  gql`
    query CoreDataLanguageSettings($companyId: ID!) {
      coreDataLanguageSettings(companyId: $companyId) { dataLanguage version }
    }
  `;
}
