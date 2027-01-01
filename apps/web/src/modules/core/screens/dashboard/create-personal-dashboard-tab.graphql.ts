// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCreatePersonalDashboardTabDocument as CoreCreatePersonalDashboardTab,
  type CoreCreatePersonalDashboardTabMutation,
  type CoreCreatePersonalDashboardTabMutationVariables,
} from './create-personal-dashboard-tab.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreCreatePersonalDashboardTab {
      coreCreatePersonalDashboardTab {
        id
        name
        scope
        version
        canEdit
        widgets { id type contribution size x y title }
      }
    }
  `;
}
