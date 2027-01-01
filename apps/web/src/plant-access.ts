// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ApolloClient } from '@apollo/client';
import { createContext } from 'react';
import type { ShellCompany } from './shell/companies.graphql.ts';

/** The current directory entry and the shell's guarded client for company commands. */
export interface PlantAccess {
  company: ShellCompany;
  plantId: string;
  companyClient: ApolloClient;
  permissions: ReadonlySet<string> | undefined;
  companyPermissions: ReadonlySet<string> | undefined;
  error: unknown;
  retry: () => Promise<unknown>;
}
export const PlantAccessContext = createContext<PlantAccess | undefined>(undefined);
