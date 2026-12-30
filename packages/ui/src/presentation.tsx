// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  DEFAULT_PRESENTATION,
  type PlantPresentation,
  type Presentation,
} from '@northmes/contracts/format';
import { createContext, type ReactNode, useContext } from 'react';

const PresentationContext = createContext<PlantPresentation | null>(null);

export function PresentationProvider({
  value,
  children,
}: {
  value: PlantPresentation;
  children: ReactNode;
}) {
  return <PresentationContext.Provider value={value}>{children}</PresentationContext.Provider>;
}

export function usePresentation(): Presentation & { readonly timeZone?: string } {
  return useContext(PresentationContext) ?? DEFAULT_PRESENTATION;
}
