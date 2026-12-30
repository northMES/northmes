// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { companiesQuery, viewerQuery } from './access-fixtures.ts';
import { plant, renderCoreAt } from './core-app.tsx';

afterEach(cleanup);

it('#729 a plant creator can only choose the plant', async () => {
  renderCoreAt(coreLinks.tools.new({ plant }).href, [
    companiesQuery(),
    viewerQuery(['core.tool:read', 'core.tool:create']),
  ]);
  expect(await screen.findByRole('radio', { name: 'Plant A' })).toBeTruthy();
  expect(screen.getAllByRole('radio')).toHaveLength(1);
});
