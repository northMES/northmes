// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  TimelineFrameDocument as TimelineFrame,
  type TimelineFrameQuery,
} from './timeline-frame.graphql.gen.ts';

if (false) {
  gql`
    query TimelineFrame {
      planningBoardChanges { cursor }
      coreViewer { plantPermissions }
      corePlantClock { timeZone productionDayStart }
      coreCalendarDeviations(first:25) { kind startsLocal endsLocal reason equipmentIds }
      coreCalendars {
        id name isDefault timeZone productionDayStart revision
        versions { id effectiveFrom cycleAnchor weekRule weeksJson }
      }
      planningTimelineSettings {
        boardBlockFields boardHoverFields
        deadlineRule frozenHours planningFactorSource planningFactor leadTimeBasis retoolOverlapsLeadTime
      }
    }
  `;
}
