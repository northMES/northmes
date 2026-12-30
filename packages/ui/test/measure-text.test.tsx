// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { unitOf } from '@northmes/contracts';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MeasureText, PresentationProvider } from '../src/index.ts';

afterEach(cleanup);

it('rounds in the supplied unit and reads its full name with the plant number format', () => {
  const { getByLabelText } = render(
    <PresentationProvider
      value={{ timeZone: 'UTC', dateFormat: 'iso', hourCycle: 'h23', numberFormat: 'pointComma' }}
    >
      <MeasureText value="1234.5678" unit={unitOf('KILOGRAM')} />
    </PresentationProvider>,
  );
  expect(getByLabelText('1.234,568 Kilograms').textContent).toBe('1.234,568 kg');
});
