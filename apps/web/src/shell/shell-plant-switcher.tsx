// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Link, useLocation, useMatches } from '@tanstack/react-router';
import { Check, ChevronsUpDown, Factory } from 'lucide-react';
import { useRef } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/primitives/dropdown-menu.tsx';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '../ui/primitives/sidebar.tsx';
import type { ShellCompany, ShellPlant } from './companies.graphql.ts';
import { plantKey, plantOf, shellSearch } from './shell-pages.ts';

function withoutEntity(fullPath: string): boolean {
  const params = fullPath.split('/').filter((segment) => segment.startsWith('$'));
  return (
    params.includes('$plant') && params.every((part) => part === '$plant' || part === '$company')
  );
}

/** Where a plant link goes: a route's full path, its $plant param and its search. */
export interface PlantSwitchTarget {
  readonly to: string;
  readonly params: { readonly plant: string };
  readonly search: Record<string, unknown>;
}

/**
 * The target of a link to the same page at another plant (ADR 0062, ADR 0067): the page on screen
 * with its search when it has no entity params, else the nearest page above it without
 * entity params, keeping only the data source, as /plant-a/planning/orders/1001 leads to
 * /plant-b/planning/orders.
 */
export function usePlantSwitchTarget(): (plant: string) => PlantSwitchTarget | undefined {
  const matches = useMatches();
  const { search } = useLocation();
  return (plant) => {
    const leaf = matches.length - 1;
    let index = leaf;
    while (index >= 0 && !withoutEntity(matches[index]?.fullPath ?? '')) index--;
    const match = matches[index];
    if (match === undefined) return undefined;
    const targetSearch: Record<string, unknown> =
      index === leaf ? { ...search } : shellSearch(search);
    if (plant !== match.params.plant) {
      const { staticData } = match;
      if ('plantScopedPaging' in staticData && staticData.plantScopedPaging) {
        delete targetSearch.page;
        delete targetSearch.after;
        delete targetSearch.before;
        delete targetSearch.warehouseId;
      }
      if (
        targetSearch.source === 'plant' &&
        'plantSelection' in staticData &&
        Array.isArray(staticData.plantSelection)
      ) {
        for (const key of staticData.plantSelection) delete targetSearch[key];
      }
    }
    return {
      to: match.fullPath,
      params: { plant },
      search: targetSearch,
    };
  };
}

/**
 * The company mark (D2 PL26, assumption 13): a square with the company's initial on the sidebar's
 * primary colour. Factory marks the plants in the menu.
 */
function CompanyMark({ company }: { readonly company: string }) {
  return (
    <span
      aria-hidden
      className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground"
    >
      {company.trim().charAt(0).toLocaleUpperCase()}
    </span>
  );
}

/** The company over the plant, the text of the switcher and of the static head. */
function CompanyAndPlant({ company, plant }: { readonly company: string; readonly plant: string }) {
  // In the rail the text is visually hidden, so the mark alone shows and the words stay (PL38).
  return (
    <span className="grid min-w-0 text-left leading-tight">
      <span className="truncate font-medium">{company}</span>
      <span className="truncate text-xs text-muted-foreground">{plant}</span>
    </span>
  );
}

export interface ShellPlantSwitcherProps {
  /** The user's companies with the plants each lets it open, in the server's order. */
  readonly companies: readonly ShellCompany[];
  /** The slug of the plant in the URL. */
  readonly plant: string;
}

/**
 * The plant switcher at the top of the sidebar (ADR 0067, D2 C1, KE7 to KE9): a 48 px button named
 * "{company}, {plant}, switch plant" that opens a menu of links to the user's plants, one group per
 * company under the company's name when the plants span two or more companies. The current plant's
 * link carries aria-current="page" and a check. The menu opens with focus on the first plant other
 * than the current one (K1); Escape returns focus to the button. Each link keeps the page as
 * usePlantSwitchTarget says. With fewer than two plants the head shows the company and the plant as
 * text, with no button.
 */
export function ShellPlantSwitcher({ companies, plant }: ShellPlantSwitcherProps) {
  const { isMobile } = useSidebar();
  const targetAt = usePlantSwitchTarget();
  const firstOther = useRef<HTMLAnchorElement>(null);
  const found = plantOf(companies, plant);
  if (found === undefined) return null;
  const { company, plant: current } = found;
  const plants = companies.flatMap((owner) => owner.plants.map((each) => plantKey(owner, each)));
  if (plants.length < 2) {
    return (
      <div className="sidebar-row min-w-0 flex-1 text-sm">
        <CompanyMark company={company.name} />
        <CompanyAndPlant company={company.name} plant={current.name} />
      </div>
    );
  }
  const firstOtherSlug = plants.find((key) => key !== plant);
  // Company labels only when the plants span two or more companies (D2, DropdownMenu).
  const withPlants = companies.filter((each) => each.plants.length > 0);
  const grouped = withPlants.length > 1;
  const link = (owner: ShellCompany, each: ShellPlant) => {
    const key = plantKey(owner, each);
    const isCurrent = key === plant;
    return (
      <DropdownMenuItem
        key={key}
        render={
          <Link
            ref={key === firstOtherSlug ? firstOther : undefined}
            {...(targetAt(key) ?? { to: '.' })}
            aria-current={isCurrent ? 'page' : undefined}
          />
        }
      >
        <Factory aria-hidden />
        <span className="min-w-0 flex-1 truncate">{each.name}</span>
        {isCurrent && <Check aria-hidden className="ml-auto" />}
      </DropdownMenuItem>
    );
  };
  return (
    <SidebarMenu className="min-w-0 flex-1">
      <SidebarMenuItem>
        <DropdownMenu
          onOpenChangeComplete={(open) => {
            if (open) firstOther.current?.focus();
          }}
        >
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                aria-label={`${company.name}, ${current.name}, switch plant`}
                className="data-popup-open:bg-sidebar-accent"
              />
            }
          >
            <CompanyMark company={company.name} />
            <CompanyAndPlant company={company.name} plant={current.name} />
            <ChevronsUpDown aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? 'bottom' : 'right'}
            align="start"
            className="min-w-56"
          >
            {grouped
              ? withPlants.map((each) => (
                  <DropdownMenuGroup key={each.id}>
                    <DropdownMenuLabel>{each.name}</DropdownMenuLabel>
                    {each.plants.map((item) => link(each, item))}
                  </DropdownMenuGroup>
                ))
              : company.plants.map((item) => link(company, item))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
