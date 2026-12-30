// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { useShell } from '@northmes/web-sdk';
import { useParams } from '@tanstack/react-router';
import { plantAddress } from '../../ui/lib/plant-address.ts';
import { CoreCompanies } from './companies.graphql.ts';

/** A place where a role is given: the company or a plant, by its scope id and name (ADR 0007). */
export interface Place {
  readonly id: string;
  readonly name: string;
}

/** Links use the full address. Article assignments and place filters use the local slug. */
export interface PlantPlace extends Place {
  readonly slug: string;
  readonly address: string;
}

/** Where the access pages run, once the user's companies loaded. */
export interface Places {
  /** The company of the plant in the URL. */
  readonly company: Place | undefined;
  /**
   * The plant in the URL on a page that reads at the plant, such as Users for a Plant admin;
   * undefined on a page that reads in company settings, at the company and every plant of it.
   */
  readonly plant: Place | undefined;
  /** The plants of the company that the user can open, as the companies list orders them. */
  readonly plants: readonly PlantPlace[];
  /** The read of the user's companies failed before it answered; undefined otherwise. */
  readonly error?: unknown;
  /** Reads the user's companies again, for Try again after an error. */
  readonly retry: () => Promise<unknown>;
}

/**
 * The plant in the URL, its company and the company's plants: the places the access pages read and
 * give roles at (design core-304, assumption: from Plant A the pages read Acme AB and Plant A,
 * never Plant B). On a page of the company's settings the pages read the company and all its
 * plants, so it answers no plant there. With skip, it reads nothing and answers no place, as for a
 * page that names no place.
 */
export function usePlaces({ skip = false }: { readonly skip?: boolean } = {}): Places {
  const { plant: address } = useParams({ strict: false });
  const companyId = useCompanyId();
  const { data, error, refetch } = useQuery(CoreCompanies, { skip });
  const retry = () => refetch();
  const companies = data?.coreCompanies ?? [];
  // A single-segment host can only identify a plant in one company.
  const qualified = address?.includes('/');
  for (const company of companies) {
    if (companyId !== undefined && companyId !== company.id) continue;
    if (!qualified && companies.length !== 1) continue;
    const owner = qualified ? company.slug : undefined;
    const plant = company.plants.find((each) => plantAddress(owner, each.slug) === address);
    if (plant !== undefined) {
      return {
        company: { id: company.id, name: company.name },
        plant: companyId !== undefined ? undefined : { id: plant.id, name: plant.name },
        plants: company.plants.map(({ id, slug: plantSlug, name }) => ({
          id,
          slug: plantSlug,
          address: plantAddress(owner, plantSlug),
          name,
        })),
        retry,
      };
    }
  }
  return {
    company: undefined,
    plant: undefined,
    plants: [],
    ...(data === undefined && error !== undefined && { error }),
    retry,
  };
}

/** The name of a place, or the fallback while the places load. */
export function placeName(place: Place | undefined, fallback: string): string {
  return place?.name ?? fallback;
}

/**
 * The company of a page that reads in company settings, such as Users for a Company admin, from
 * the shell (ADR 0066, #876), or undefined on a page that reads at the plant (ADR 0092).
 */
export function useCompanyId(): string | undefined {
  return useShell().companyId;
}

/**
 * The variables that name the company in an access read or command of a page of the company's
 * settings, whose requests carry no plant (ADR 0066): { companyId }, or none on a plant's page.
 */
export function useCompanyVariables(): { readonly companyId?: string } {
  const companyId = useCompanyId();
  return companyId === undefined ? {} : { companyId };
}
