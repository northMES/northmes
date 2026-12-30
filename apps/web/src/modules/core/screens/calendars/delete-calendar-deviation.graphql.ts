// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreDeleteCalendarDeviationDocument as CoreDeleteCalendarDeviation,
  type CoreDeleteCalendarDeviationMutation,
  type CoreDeleteCalendarDeviationMutationVariables,
} from './delete-calendar-deviation.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreDeleteCalendarDeviation($input: CoreDeleteCalendarDeviationInput!) {
      coreDeleteCalendarDeviation(input: $input) { id }
    }
  `;
}
