// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineEventContract } from '@northmes/contracts';
import { z } from 'zod';

/** The plant is the plan's id, its revision the entity version. Null invalidates the range. */
export const planRevised = defineEventContract({
  name: 'planning.plan.revised',
  entity: 'planning.plan',
  version: 1,
  data: z.object({ changedJobOrderIds: z.array(z.uuid()).max(200).nullable() }),
});
