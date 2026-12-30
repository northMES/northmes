// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'Plant clock for the boundaries of a workload request.' })
export class WorkloadClock {
  @Field(() => String, { description: 'IANA time zone of the plant.' }) timeZone!: string;
  @Field(() => String, { description: 'Local start of a production day in HH:mm.' })
  productionDayStart!: string;
}
