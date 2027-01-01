// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A local machine assignment on an active article routing.' })
export class MachineOperation {
  @Field(() => ID, { description: 'Local machine assignment id.' }) id!: string;
  @Field(() => ID, { description: 'Shared routing operation id.' }) routingOperationId!: string;
  @Field(() => ID, { description: 'Machine id.' }) equipmentId!: string;
  @Field(() => String, { description: 'Article code.' }) articleNumber!: string;
  @Field(() => Int, { description: 'Operation number.' }) operationNumber!: number;
  @Field(() => String, { description: 'Operation name.' }) name!: string;
  @Field(() => Boolean, { description: 'Whether this machine is the default for the operation.' })
  isDefault!: boolean;
}
