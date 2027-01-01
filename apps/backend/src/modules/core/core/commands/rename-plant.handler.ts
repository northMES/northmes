// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 Krister Johansson trading as Flexmatic
import type { renamePlant } from '@northmes/core-contracts';
import type { z } from 'zod';
import type { CoreContext } from './context.ts';

type Lookup = Pick<CoreContext, 'tx' | 'plantId'>;

// Principal resolution can read the entire directory. Only lock the request plant.
export const renamePlantHandler = {
  target: {
    entity: 'Plant',
    async scopeOf(id: string, { plantId }: Lookup) {
      return id === plantId ? plantId : undefined;
    },
    async load(id: string, { tx, plantId }: Lookup) {
      if (id !== plantId) return undefined;
      return tx
        .selectFrom('core.plant')
        .select(['id as scope_id', 'version'])
        .where('id', '=', plantId)
        .forUpdate()
        .executeTakeFirst();
    },
  },
  async handle(
    { name }: z.output<typeof renamePlant.input>,
    { tx, target }: CoreContext<{ scope_id: string; version: number }>,
  ) {
    return tx
      .updateTable('core.plant')
      .set({ name })
      .where('id', '=', target.scope_id)
      .returning(['id', 'slug', 'name', 'version'])
      .executeTakeFirstOrThrow();
  },
};
