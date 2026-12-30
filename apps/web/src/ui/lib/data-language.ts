// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createContext, useContext } from 'react';

const DataLanguage = createContext<string | undefined>(undefined);
export const DataLanguageProvider = DataLanguage.Provider;

/** Leave lang absent until the plant's company has a data language (ADR 0053). */
export function useDataLanguage() {
  return useContext(DataLanguage);
}
