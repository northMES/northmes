// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ServerEnv } from '@northmes/sdk/config';

export const exampleCompanyId = '019a0000-0000-7000-8000-00000000c001';
export const examplePlantIds = [
  '019a0000-0000-7000-8000-00000000a001',
  '019a0000-0000-7000-8000-00000000a002',
] as const;

/** The demo, development and E2E stacks explicitly start the server in development mode. */
export function isExamplePlant(mode: ServerEnv['NODE_ENV'], companyId: string, plantId: string) {
  return (
    mode === 'development' &&
    companyId === exampleCompanyId &&
    examplePlantIds.some((id) => id === plantId)
  );
}
