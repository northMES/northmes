// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { sql, type Transaction } from 'kysely';
import type { CoreDatabase } from '../infrastructure/database.ts';

export const deviationLimit = 500;

/** Keep wall clocks out of the server's time zone. */
function intervals(tx: Transaction<CoreDatabase>, plantId: string) {
  return tx
    .selectFrom('core.calendar_deviation as d')
    .where('d.scope_id', '=', plantId)
    .select([
      'd.kind',
      'd.applies_to_all as all',
      sql<string>`to_char(d.starts_local, 'YYYY-MM-DD"T"HH24:MI')`.as('startsLocal'),
      sql<string>`to_char(d.ends_local, 'YYYY-MM-DD"T"HH24:MI')`.as('endsLocal'),
    ]);
}

export function deviationsAt(tx: Transaction<CoreDatabase>, plantId: string) {
  return intervals(tx, plantId).select([
    'd.id',
    'd.reason',
    sql<string[]>`array(select equipment_id from core.calendar_deviation_equipment
        where deviation_id = d.id and scope_id = d.scope_id order by equipment_id)`.as(
      'equipmentIds',
    ),
  ]);
}

/** Match by id before handing codes to planning. Missing or hidden links
 * never turn a machine deviation into a plant-wide one. */
export async function machineDeviations(
  tx: Transaction<CoreDatabase>,
  plantId: string,
  equipmentId: string,
  code: string,
) {
  const rows = await intervals(tx, plantId)
    .where(({ eb, or, exists, selectFrom }) =>
      or([
        eb('d.applies_to_all', '=', true),
        exists(
          selectFrom('core.calendar_deviation_equipment as link')
            .select('link.id')
            .whereRef('link.scope_id', '=', 'd.scope_id')
            .whereRef('link.deviation_id', '=', 'd.id')
            .where('link.equipment_id', '=', equipmentId),
        ),
      ]),
    )
    .execute();
  return rows.map(({ all, ...interval }) => (all ? interval : { ...interval, equipment: [code] }));
}
