// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { companiesQuery, settingsViewerQuery, viewerQuery } from './access-fixtures.ts';
import { plant, renderCoreAt } from './core-app.tsx';

afterEach(cleanup);

for (const company of [true, false]) {
  const title = company ? 'Company formats' : 'Plant formats';
  it(`E06-S13 ${title} refuses a viewer without settings permission at that scope`, async () => {
    const link = company ? coreLinks.settings.companyFormats : coreLinks.settings.plantFormats;
    renderCoreAt(link({ plant }).href, [
      company ? settingsViewerQuery([]) : viewerQuery([]),
      companiesQuery(),
    ]);
    expect(await screen.findByRole('heading', { name: `No access to ${title}` })).toBeDefined();
    expect(
      await screen.findByText(
        company ? /core.settings:manage.*Acme AB/ : /core.settings:manage.*Plant A/,
      ),
    ).toBeDefined();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
}
