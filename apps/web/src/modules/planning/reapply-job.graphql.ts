// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { ReapplyJobDocument as ReapplyJob } from './reapply-job.graphql.gen.ts';

if (false) {
  gql`
    query ReapplyJob($orderId: ID!) {
      planningGanttJobs(orderIds: [$orderId], first: 5000) { id version status }
    }
  `;
}
