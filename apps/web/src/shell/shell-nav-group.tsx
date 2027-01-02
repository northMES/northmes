// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Link, useRouterState } from '@tanstack/react-router';
import { cn } from 'cn';
import { Check, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { MenuGroup, MenuLink } from '../modules.ts';
import { NavIcon } from '../ui/components/nav-icon/index.ts';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../ui/primitives/collapsible.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/primitives/dropdown-menu.tsx';
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '../ui/primitives/sidebar.tsx';
import { currentOf, shellSearch } from './shell-pages.ts';

export interface ShellNavGroupProps {
  /** The nested group's label and icon. */
  readonly group: Pick<MenuGroup, 'label' | 'icon'>;
  /** The group's entries the user may open, in order; the sidebar leaves out a group without any. */
  readonly entries: readonly MenuLink[];
  /** The label of the module whose sidebar group holds the group, the rail flyout's heading. */
  readonly moduleLabel: string;
  /** The slug of the plant in the URL, whose links the entries are. */
  readonly plant: string;
  /** Whether the group is open in the labelled sidebar and the sheet, from useNavGroupsOpen. */
  readonly open: boolean;
  /** Opens or closes the group in the labelled sidebar and the sheet, at the user's choice. */
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * Which nested groups are open in the labelled sidebar and the sheet, given the keys of the groups
 * that hold the page on screen: a group is open by default when it holds that page, then the
 * user's choice, until the user goes to a page of the group again, which opens it. The sidebar
 * holds the choice rather than each group, so it lasts while the 320 px sheet is closed, which
 * unmounts the groups in it.
 */
export function useNavGroupsOpen(holding: readonly string[]) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(holding));
  const [held, setHeld] = useState(holding);
  if (held.join('\n') !== holding.join('\n')) {
    setHeld(holding);
    const entered = holding.filter((key) => !held.includes(key));
    if (entered.length > 0) setOpen(new Set([...open, ...entered]));
  }
  const setGroupOpen = (key: string, next: boolean) =>
    setOpen((current) => {
      const changed = new Set(current);
      if (next) changed.add(key);
      else changed.delete(key);
      return changed;
    });
  return [open, setGroupOpen] as const;
}

/**
 * A nested group in a module's sidebar group (D2 PL5), such as core's Master data. In the
 * labelled sidebar and the sheet it is a disclosure button with its icon, its label and a chevron,
 * with its entries one level down; it opens by default when it holds the page on screen. While it
 * holds that page it carries aria-current="true", and when closed it is marked in --sidebar-accent,
 * not the --sidebar-primary of the page's own entry. In the rail it is the group's icon with its
 * label in a tooltip, a button that opens a flyout to its right (KE28): a menu named by the group,
 * headed by the module, whose items are the entries' links, the current one with a check. The
 * icon carries aria-current="true" while the group holds the page on screen, and Escape returns
 * focus to it (KE29). The group has no page of its own.
 */
export function ShellNavGroup({
  group,
  entries,
  moduleLabel,
  plant,
  open,
  onOpenChange,
}: ShellNavGroupProps) {
  const { isMobile, state, setOpenMobile } = useSidebar();
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const links = entries.map(({ label, icon, link }) => {
    const href = link({ plant }).href;
    return { label, icon, href, current: currentOf(href, pathname, plant) };
  });
  const holdsCurrent = links.some(({ current }) => current !== undefined);
  if (state === 'collapsed' && !isMobile) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                isActive={holdsCurrent}
                aria-current={holdsCurrent ? 'true' : undefined}
                tooltip={{ children: group.label, role: 'tooltip' }}
                className="data-popup-open:bg-sidebar-accent"
              />
            }
          >
            <NavIcon name={group.icon} />
            <span>{group.label}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="start"
            aria-label={group.label}
            className="min-w-56"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel>{moduleLabel}</DropdownMenuLabel>
              {links.map(({ label, icon, href, current }) => (
                <DropdownMenuItem
                  key={href}
                  render={
                    <Link
                      to={href}
                      search={shellSearch}
                      activeOptions={{ exact: true }}
                      aria-current={current === 'true' ? 'true' : undefined}
                    />
                  }
                >
                  <NavIcon name={icon} />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {current !== undefined && <Check aria-hidden className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {/* The flyout replaces the open list. Keep its height so the next module and the
            scroll position stay put, without leaving any hidden links in the tab order. */}
        {open && (
          <div
            aria-hidden
            style={{ height: `calc(${links.length} * var(--sidebar-entry-height))` }}
          />
        )}
      </SidebarMenuItem>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarMenuItem />}>
      <CollapsibleTrigger
        aria-current={holdsCurrent ? 'true' : undefined}
        render={<SidebarMenuButton />}
        className={cn(holdsCurrent && !open && 'bg-sidebar-accent text-sidebar-accent-foreground')}
      >
        <NavIcon name={group.icon} />
        <span className="min-w-0 flex-1 truncate">{group.label}</span>
        <ChevronRight
          aria-hidden
          className={cn('motion-safe:transition-transform', open && 'rotate-90')}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub className="gap-0 py-0">
          {links.map(({ label, icon, href, current }) => (
            <SidebarMenuSubItem key={href}>
              <SidebarMenuSubButton
                isActive={current !== undefined}
                className="h-(--sidebar-entry-height)"
                render={
                  <Link
                    to={href}
                    search={shellSearch}
                    activeOptions={{ exact: true }}
                    aria-current={current === 'true' ? 'true' : undefined}
                    onClick={() => setOpenMobile(false)}
                  />
                }
              >
                <NavIcon name={icon} />
                <span>{label}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}
