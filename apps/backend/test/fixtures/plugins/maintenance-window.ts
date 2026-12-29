// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { commitScheduleChanges } from '@northmes/planning-contracts';
import { defineModule } from '@northmes/sdk';
import { CommandValidator } from '@northmes/sdk/commands';

const maintenance = CommandValidator(commitScheduleChanges, {
  name: 'maintenance',
  async check({ moves }) {
    return moves.some(
      (move) =>
        move.setupStartAt < '2030-01-07T13:00:00.000Z' && move.endAt > '2030-01-07T12:00:00.000Z',
    )
      ? { verdict: 'veto', message: 'Machine reserved for maintenance.' }
      : { verdict: 'pass' };
  },
});

@Module({ providers: [maintenance] })
class MaintenanceModule {}

export const maintenanceWindow = defineModule({
  id: 'maintenance-window',
  version: '0.0.0',
  northmes: '>=0.0.0-0 <1.0.0-0',
  dependsOn: ['planning'],
  server: async () => ({ default: MaintenanceModule }),
});
