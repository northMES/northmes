// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ObjectType } from '@nestjs/graphql';
import { MaterialRevision } from './material-revision.type.ts';

@ObjectType({ description: 'The active materials on one released operation.' })
export class OperationMaterials extends MaterialRevision {
  @Field(() => Boolean, { description: 'Whether the operation has any active material lines.' })
  hasMaterials!: boolean;
  @Field(() => String, { description: 'Operation number on the order.' }) displayNumber!: string;
  @Field(() => Boolean, { description: 'Whether the operation and its jobs are still unstarted.' })
  editable!: boolean;
}
