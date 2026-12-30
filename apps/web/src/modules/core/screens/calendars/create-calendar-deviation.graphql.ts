// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCreateCalendarDeviationDocument as CoreCreateCalendarDeviation,
  type CoreCreateCalendarDeviationMutation,
  type CoreCreateCalendarDeviationMutationVariables,
} from './create-calendar-deviation.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreCreateCalendarDeviation($input: CoreCreateCalendarDeviationInput!) {
      coreCreateCalendarDeviation(input: $input) { id }
    }
  `;
}
