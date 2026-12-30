// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFile } from 'node:fs/promises';
import { emptyTemplateDatabase, useTestDatabase, withClient } from '@northmes/testing';
import { describe, expect, it } from 'vitest';

describe('company links on upgrade', () => {
  const db = useTestDatabase({ template: emptyTemplateDatabase });

  it('E05-S03 assigns existing companies stable slugs in id order, including duplicate names', async () => {
    const migration = await readFile(
      new URL('../../src/modules/core/migrations/20261230111525_company_slug.sql', import.meta.url),
      'utf8',
    );
    await withClient({ connectionString: db.ownerUrl }, async (client) => {
      await client.query('begin');
      await client.query('create schema core authorization nm_mod_core');
      await client.query('set local role nm_mod_core');
      await client.query('create table core.company (id uuid primary key, name text not null)');
      await client.query(`insert into core.company values
        ('00000000-0000-7000-8000-000000000002', 'Mill'),
        ('00000000-0000-7000-8000-000000000001', 'Mill'),
        ('00000000-0000-7000-8000-000000000003', 'API'),
        ('00000000-0000-7000-8000-000000000004', '工場')`);
      await client.query(migration);
      expect((await client.query('select slug from core.company order by id')).rows).toEqual([
        { slug: 'mill' },
        { slug: 'mill-2' },
        { slug: 'api-2' },
        { slug: 'company' },
      ]);
      await client.query('rollback');
    });
  });
});
