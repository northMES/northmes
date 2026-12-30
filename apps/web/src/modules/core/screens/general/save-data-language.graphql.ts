// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreSaveDataLanguageDocument as CoreSaveDataLanguage,
  type CoreSaveDataLanguageMutation,
  type CoreSaveDataLanguageMutationVariables,
} from './save-data-language.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreSaveDataLanguage($input: CoreSaveDataLanguageInput!) {
      coreSaveDataLanguage(input: $input) { dataLanguage version }
    }
  `;
}
