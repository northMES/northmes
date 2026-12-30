// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createContext } from 'react';

/** A successful retry can restore API access without a browser online event. */
export const ReconnectContext = createContext<(() => void) | undefined>(undefined);
