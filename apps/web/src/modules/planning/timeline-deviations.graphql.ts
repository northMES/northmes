// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { TimelineDeviationsDocument as TimelineDeviations } from './timeline-deviations.graphql.gen.ts';

if (false) {
  gql`
    query TimelineDeviations {
      coreCalendarDeviations { kind startsLocal endsLocal reason equipmentIds }
    }
  `;
}
