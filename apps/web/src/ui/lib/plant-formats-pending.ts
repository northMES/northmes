// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createContext } from 'react';

/** Only the first read blocks input. Refreshes keep the last known formats available. */
export const PlantFormatsPending = createContext(false);
