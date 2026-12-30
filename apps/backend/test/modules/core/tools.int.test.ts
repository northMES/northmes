// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { hostFactory } from '@northmes/backend/testing';
import { tools } from '@northmes/core-contracts';
import {
  createTestApp,
  masterDataContract,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe } from 'vitest';
import { givenMasterDataPlace } from '../../fixtures/master-data-place.ts';

describe('tools', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;

  beforeAll(async () => {
    testApp = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await testApp.app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await testApp?.app.close();
  });

  masterDataContract(tools, {
    story: 'E06-S04',
    given: () => givenMasterDataPlace(testApp, db.ownerUrl, 'core.tool:read'),
  });
});
