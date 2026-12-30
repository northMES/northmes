// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createContext } from 'react';

/** A successful retry can restore API access without a browser online event. */
export const ReconnectContext = createContext<(() => void) | undefined>(undefined);

/** Only for read-only connectivity checks that never populate the plant cache. */
export const connectionProbe = { cache: 'no-store', northmesConnectionProbe: true } as const;
