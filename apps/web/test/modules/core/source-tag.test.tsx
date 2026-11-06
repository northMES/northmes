// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SourceTag,
  type SourceTagKind,
} from '../../../src/modules/core/components/source-tag/source-tag.tsx';

afterEach(cleanup);

describe('SourceTag (design #729): who set a master data value, as an icon mark', () => {
  it.each<[SourceTagKind, string, string]>([
    ['erp', 'From the ERP', 'neutral'],
    ['northmes', 'Set in NorthMES', 'info'],
    ['kept', 'Kept in NorthMES', 'warning'],
    ['import', 'Created by the import', 'warning'],
  ])('%s is an icon named %s in the %s tone', (kind, name, tone) => {
    render(<SourceTag kind={kind} />);

    const mark = screen.getByRole('button', { name });
    expect(mark.getAttribute('data-tone')).toBe(tone);
    expect(mark.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
