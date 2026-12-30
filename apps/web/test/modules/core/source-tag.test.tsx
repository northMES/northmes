// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SourceTag,
  type SourceTagKind,
} from '../../../src/modules/core/components/source-tag/source-tag.tsx';

afterEach(cleanup);

describe('SourceTag (#729): who set a master data value, as an icon mark', () => {
  it.each<[SourceTagKind, string, string, string]>([
    ['erp', 'From the ERP', 'neutral', 'lucide-lock'],
    ['northmes', 'Set in NorthMES', 'info', 'lucide-pencil'],
    ['kept', 'Kept in NorthMES', 'warning', 'lucide-shield-check'],
    ['import', 'Created by the import', 'warning', 'lucide-triangle-alert'],
  ])('#729 %s is a mark named %s in the %s tone with the %s icon', (kind, name, tone, icon) => {
    render(<SourceTag kind={kind} />);

    const mark = screen.getByRole('button', { name });
    expect(mark.getAttribute('data-mark-tone')).toBe(tone);
    const svg = mark.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(icon)).toBe(true);
  });
});
