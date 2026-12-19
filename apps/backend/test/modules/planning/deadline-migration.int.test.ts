// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { givenArticle } from '@northmes/backend/testing';
import { emptyTemplateDatabase, given, useTestDatabase } from '@northmes/testing';
import { expect, it, onTestFinished } from 'vitest';
import { inRepoCatalog } from '../../../src/boot/boot.ts';
import { migrate } from '../../../src/migrate/runner.ts';
import { inRepoMigrationsDir } from '../../../src/modules.ts';

const db = useTestDatabase({ template: emptyTemplateDatabase });

it('E07-S01 upgrading a released order preserves its version and leaves its deadline unknown', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'northmes-deadline-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const copy = (name: string) =>
    copyFileSync(join(inRepoMigrationsDir('planning'), name), join(dir, name));
  const catalog = inRepoCatalog().map((entry) =>
    entry.manifest.id === 'planning' ? { ...entry, migrationsDir: dir } : entry,
  );
  copy('20261008131056_production_order.sql');
  await migrate({ ownerUrl: db.ownerUrl, catalog });
  const plant = given.plant();
  const article = await givenArticle(db.ownerUrl, { code: 'A', name: 'Bracket', plants: [plant] });
  const context = {
    principal: { type: 'system', id: 'fixture' },
    scopes: [plant],
    reason: 'fixture',
  } as const;
  await db.command(context, (tx) =>
    tx.query(
      `insert into planning.production_order (scope_id, number, article_id, quantity, status, version)
     values ($1, '6101', $2, 1, 'released', 7)`,
      [plant, article],
    ),
  );
  copy('20261218175730_production_order_deadline.sql');
  copy('20261218175731_production_order_deadline_validate.sql');
  await migrate({ ownerUrl: db.ownerUrl, catalog });
  const result = await db.command(context, (tx) =>
    tx.query(
      'select number, status, version, deadline_date, deadline_time from planning.production_order',
    ),
  );
  expect(result.rows).toEqual([
    { number: '6101', status: 'released', version: 7, deadline_date: null, deadline_time: null },
  ]);
});
