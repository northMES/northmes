// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
} from '../../../src/ui/primitives/sidebar.tsx';

afterEach(cleanup);

function Frame({ children, open = true }: { children: React.ReactNode; open?: boolean }) {
  return (
    <SidebarProvider open={open}>
      <Sidebar collapsible="icon">
        <SidebarContent>
          <SidebarGroup>{children}</SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  );
}

describe('Sidebar', () => {
  it("E04-S02 a group label is a div with its data-slot, data-sidebar and the caller's class and id", () => {
    render(
      <Frame>
        <SidebarGroupLabel id="planning" className="caller">
          Planning
        </SidebarGroupLabel>
      </Frame>,
    );

    const label = screen.getByText('Planning');
    expect(label.tagName).toBe('DIV');
    expect(label.id).toBe('planning');
    expect(label.dataset.slot).toBe('sidebar-group-label');
    expect(label.dataset.sidebar).toBe('group-label');
    expect(label.classList.contains('caller')).toBe(true);
  });

  it("E04-S02 a group label renders as the caller's element", () => {
    render(
      <Frame>
        {/* biome-ignore lint/a11y/useHeadingContent: the label's children fill the heading. */}
        <SidebarGroupLabel render={<h2 />}>Planning</SidebarGroupLabel>
      </Frame>,
    );

    const label = screen.getByRole('heading', { level: 2, name: 'Planning' });
    expect(label.dataset.slot).toBe('sidebar-group-label');
  });

  it('E04-S02 a menu button is a button that keeps its size, its active state and its data-slot', () => {
    render(
      <Frame>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" isActive>
              Plant A
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton>Plant B</SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </Frame>,
    );

    const active = screen.getByRole('button', { name: 'Plant A' });
    expect(active.dataset.slot).toBe('sidebar-menu-button');
    expect(active.dataset.sidebar).toBe('menu-button');
    expect(active.dataset.size).toBe('lg');
    expect(active.hasAttribute('data-active')).toBe(true);
    const other = screen.getByRole('button', { name: 'Plant B' });
    expect(other.dataset.size).toBe('default');
    expect(other.hasAttribute('data-active')).toBe(false);
  });

  it('E04-S02 a menu button, a group action and a menu action are plain buttons in a form, and pressing them submits nothing', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: React.SyntheticEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Frame>
          <SidebarGroupAction aria-label="Add group" />
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton>Planning</SidebarMenuButton>
              <SidebarMenuAction aria-label="More" />
            </SidebarMenuItem>
          </SidebarMenu>
        </Frame>
      </form>,
    );

    for (const name of ['Add group', 'Planning', 'More']) {
      expect(screen.getByRole('button', { name }).getAttribute('type'), name).toBe('button');
      await user.click(screen.getByRole('button', { name }));
    }
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("E04-S02 a menu button renders as the caller's link, with its own props and handlers kept and the button's merged in", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn((event: React.MouseEvent) => event.preventDefault());
    const ref = createRef<HTMLAnchorElement>();
    render(
      <Frame>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive
              className="caller"
              render={<a ref={ref} href="orders" aria-current="page" onClick={onClick} />}
            >
              Orders
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </Frame>,
    );

    const link = screen.getByRole('link', { name: 'Orders' });
    expect(link.getAttribute('href')).toBe('orders');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(link.dataset.slot).toBe('sidebar-menu-button');
    expect(link.hasAttribute('data-active')).toBe(true);
    expect(link.classList.contains('caller')).toBe(true);
    expect(ref.current).toBe(link);
    await user.click(link);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('E04-S02 a menu button with a tooltip shows it on focus while the sidebar is collapsed', async () => {
    render(
      <Frame open={false}>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={{ children: 'Planning', role: 'tooltip' }}>
              <span>Planning</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </Frame>,
    );
    const button = screen.getByRole('button', { name: 'Planning' });
    expect(button.dataset.slot).toBe('sidebar-menu-button');

    act(() => button.focus());

    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Planning'));
  });

  it("E04-S02 a sub button is a link by default with its size and active state, or the caller's element", () => {
    render(
      <Frame>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuSub>
              <SidebarMenuSubItem>
                <SidebarMenuSubButton href="#board" isActive>
                  Board
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
              <SidebarMenuSubItem>
                <SidebarMenuSubButton size="sm" render={<a href="#gantt" />}>
                  Gantt
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            </SidebarMenuSub>
          </SidebarMenuItem>
        </SidebarMenu>
      </Frame>,
    );

    const board = screen.getByRole('link', { name: 'Board' });
    expect(board.dataset.slot).toBe('sidebar-menu-sub-button');
    expect(board.dataset.size).toBe('md');
    expect(board.hasAttribute('data-active')).toBe(true);
    const gantt = screen.getByRole('link', { name: 'Gantt' });
    expect(gantt.getAttribute('href')).toBe('#gantt');
    expect(gantt.dataset.size).toBe('sm');
    expect(gantt.hasAttribute('data-active')).toBe(false);
  });

  it('E04-S02 a group action and a menu action keep their data-slot and data-sidebar', () => {
    render(
      <Frame>
        <SidebarGroupAction aria-label="Add group" />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton>Planning</SidebarMenuButton>
            <SidebarMenuAction aria-label="More" showOnHover />
          </SidebarMenuItem>
        </SidebarMenu>
      </Frame>,
    );

    const group = screen.getByRole('button', { name: 'Add group' });
    expect(group.dataset.slot).toBe('sidebar-group-action');
    expect(group.dataset.sidebar).toBe('group-action');
    const more = screen.getByRole('button', { name: 'More' });
    expect(more.dataset.slot).toBe('sidebar-menu-action');
    expect(more.dataset.sidebar).toBe('menu-action');
  });
});
