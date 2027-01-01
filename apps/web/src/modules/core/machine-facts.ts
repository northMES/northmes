// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { MachineRow } from './equipment-list.graphql.ts';

/** The color of the machine's stripe: its own, else its group's. */
export function stripeColorOf(machine: Pick<MachineRow, 'color' | 'group'>): string | undefined {
  return machine.color ?? machine.group?.color;
}

/** The machines in a group, in the order of `machines`, which the API sorts by code. */
export function machinesIn(machines: readonly MachineRow[], groupId: string): MachineRow[] {
  return machines.filter((machine) => machine.groupId === groupId);
}
