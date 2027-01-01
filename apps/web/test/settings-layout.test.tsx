// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../src/modules.ts';
import {
  companies,
  crumbs,
  equipment,
  fakeApi,
  focusedName,
  isBefore,
  linksIn,
  renderShellAt,
  reports,
  settingsModule,
  setViewport,
  viewer,
} from './settings-fixtures.tsx';

afterEach(() => {
  cleanup();
  setViewport(1440, 900);
  localStorage.clear();
});

/** A fake API for a user with these permissions at Plant A and at Acme AB. */
function api(plantPermissions: readonly string[], companyPermissions: readonly string[] = []) {
  return fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => viewer(plantPermissions, companyPermissions),
  });
}

describe('plant settings', () => {
  it('E05-S15 a user who can only rename the plant finds Plant through Settings', async () => {
    const { fetch } = api(['core.plant:update']);
    renderShellAt('/plant-a/articles', shellModules, { fetch });
    const button = await within(await screen.findByRole('banner')).findByRole('link', {
      name: 'Settings',
    });
    expect(button.getAttribute('href')).toBe('/plant-a/settings/plant');
    await userEvent.click(button);
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() => expect(linksIn(settings)).toEqual([['Plant', '/plant-a/settings/plant']]));
  });

  it('E04-S02 a plant route whose nav entry is in the settings area renders the plant settings navigation in main and leaves the entry out of the main sidebar', async () => {
    const { fetch } = api(['equipment.calendar:read']);
    renderShellAt('/plant-a/settings/equipment/machines', [equipment], { fetch });

    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    expect(screen.getByRole('main').contains(settings)).toBe(true);
    await waitFor(() =>
      expect(linksIn(settings)).toEqual([
        ['Machines', '/plant-a/settings/equipment/machines'],
        ['Calendars', '/plant-a/settings/equipment/calendars'],
      ]),
    );
    expect(
      within(settings).getByRole('link', { name: 'Machines' }).getAttribute('aria-current'),
    ).toBe('page');
    const sidebar = screen.getByRole('navigation', { name: 'Main' });
    expect(within(sidebar).queryByRole('link', { name: 'Machines' })).toBeNull();
    expect(within(sidebar).getByRole('link', { name: 'Tools' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Machines' })).toBeDefined();
  });

  it('E04-S02 a plant settings page keeps the plant title and adds a Settings crumb after the plant', async () => {
    const { fetch } = api([]);
    renderShellAt('/plant-a/settings/equipment/machines', [equipment], { fetch });
    await screen.findByRole('navigation', { name: 'Plant A settings' });

    await waitFor(() => expect(crumbs()).toEqual(['Plant A', 'Settings', 'Machines']));
    expect(document.title).toBe('Machines · Plant A · NorthMES');
  });

  it('E04-S02 the plant settings navigation puts the entries of every module other than core in one Modules group, in module order', async () => {
    const { fetch } = api(['core.user:read']);
    const modules = [
      ...shellModules,
      equipment,
      settingsModule('quality', 'Quality', 30),
      settingsModule('maintenance', 'Maintenance', 40),
    ];
    renderShellAt('/plant-a/settings/equipment/machines', modules, { fetch });

    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() => expect(within(settings).getAllByText('Modules')).toHaveLength(1));
    expect(linksIn(within(settings).getByRole('list', { name: 'Modules' }))).toEqual([
      ['Machines', '/plant-a/settings/equipment/machines'],
      ['Quality plans', '/plant-a/settings/quality/plans'],
      ['Maintenance plans', '/plant-a/settings/maintenance/plans'],
    ]);
  });

  it('#762 #766 the plant settings navigation lists Planning rules, then Board fields, in the Modules group for a user who administers the plant', async () => {
    const { fetch } = api(['planning.settings:manage']);
    renderShellAt('/plant-a/settings/planning/board-fields', shellModules, { fetch });

    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(within(settings).getByRole('list', { name: 'Modules' }))).toEqual([
        ['Planning rules', '/plant-a/settings/planning'],
        ['Board fields', '/plant-a/settings/planning/board-fields'],
      ]),
    );
    expect(
      within(settings).getByRole('link', { name: 'Board fields' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      within(settings).getByRole('link', { name: 'Planning rules' }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it("E04-S02 the plant settings navigation ends with the company's settings as a group of its entries, Users and Roles under Acme AB settings, for a user who may open them, and has no such group for a user who may not (#876)", async () => {
    const { fetch } = api([], ['core.user:read', 'core.role:read']);
    renderShellAt('/plant-a/settings/equipment/machines', [...shellModules, equipment], { fetch });

    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    const company = await within(settings).findByRole('list', { name: 'Acme AB settings' });
    expect(linksIn(company)).toEqual([
      ['Users', '/plant-a/settings/users'],
      ['Roles', '/plant-a/settings/roles'],
    ]);
    expect(within(settings).queryByRole('link', { name: 'Acme AB settings' })).toBeNull();
    // The group comes last, after the plant's own entries.
    const lists = within(settings).getAllByRole('list');
    expect(lists[lists.length - 1]).toBe(company);

    cleanup();
    // Calendars needs a permission, so once it shows the viewer's answer has arrived, and a
    // company group would show by then too.
    const without = api(['equipment.calendar:read']);
    renderShellAt('/plant-a/settings/equipment/machines', [...shellModules, equipment], {
      fetch: without.fetch,
    });
    const plantOnly = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await within(plantOnly).findByRole('link', { name: 'Calendars' });
    expect(within(plantOnly).queryByRole('list', { name: 'Acme AB settings' })).toBeNull();
    expect(within(plantOnly).queryByRole('link', { name: 'Users' })).toBeNull();
  });

  it('E04-S02 opening a settings page collapses the main sidebar to the rail and focus goes to the page h1, as on any route change', async () => {
    const user = userEvent.setup();
    const { fetch } = api([]);
    renderShellAt('/plant-a/equipment/tools', [equipment], { fetch });
    await screen.findByRole('heading', { level: 1, name: 'Tools' });
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeDefined();

    await user.click(await screen.findByRole('link', { name: 'Settings' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Machines' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    const trigger = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it("E04-S02 leaving settings returns the main sidebar to the user's own state, and an expand on a settings page lasts that visit", async () => {
    const user = userEvent.setup();
    const { fetch } = api(['equipment.calendar:read']);
    renderShellAt('/plant-a/equipment/tools', [equipment], { fetch });
    await screen.findByRole('heading', { level: 1, name: 'Tools' });

    await user.click(await screen.findByRole('link', { name: 'Settings' }));
    await screen.findByRole('heading', { level: 1, name: 'Machines' });
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    const settings = screen.getByRole('navigation', { name: 'Plant A settings' });
    await user.click(within(settings).getByRole('link', { name: 'Calendars' }));
    await screen.findByRole('heading', { level: 1, name: 'Calendars' });
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeDefined();

    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Tools' }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Tools' });
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    await user.click(await screen.findByRole('link', { name: 'Settings' }));
    await screen.findByRole('heading', { level: 1, name: 'Machines' });
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeDefined();

    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Tools' }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Tools' });
    // The user collapsed the sidebar before going to settings, so it stays the rail.
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeDefined();
  });

  it('E04-S02 the skip link lands after the settings navigation', async () => {
    const user = userEvent.setup();
    const { fetch } = api([]);
    renderShellAt('/plant-a/settings/equipment/machines', [equipment], { fetch });
    await screen.findByRole('navigation', { name: 'Plant A settings' });
    await screen.findByRole('heading', { level: 1, name: 'Machines' });

    await user.tab();
    expect(focusedName()).toBe('Skip to main content');
    await user.keyboard('{Enter}');
    await user.tab();

    expect(focusedName()).toBe('First control of Machines');
  });
});

describe('plant settings below 768 px', () => {
  it('E04-S02 at 320 px the plant settings navigation sits above the page in main', async () => {
    setViewport(320, 640);
    const { fetch } = api(['equipment.calendar:read']);
    renderShellAt('/plant-a/settings/equipment/machines', [equipment], { fetch });

    const heading = await screen.findByRole('heading', { level: 1, name: 'Machines' });
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    expect(screen.getByRole('main').contains(settings)).toBe(true);
    await waitFor(() => expect(isBefore(settings, heading)).toBe(true));
    expect(screen.queryByRole('link', { name: /^Back to/ })).toBeNull();
  });
});

describe('the Settings button', () => {
  it('E04-S02 the Settings button in the top bar opens the settings of the plant on screen, after the page actions', async () => {
    const { fetch } = api([]);
    renderShellAt('/plant-a/equipment/tools', [equipment], { fetch });
    await screen.findByRole('heading', { level: 1, name: 'Tools' });

    const button = await within(await screen.findByRole('banner')).findByRole('link', {
      name: 'Settings',
    });
    expect(button.getAttribute('href')).toBe('/plant-a/settings/equipment/machines');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('E04-S02 a user with only company settings goes to the first company settings page they may open, and a user with neither sees no Settings button', async () => {
    const companyOnly = api(['core.article:read'], ['core.role:read']);
    renderShellAt('/plant-a/articles', shellModules, { fetch: companyOnly.fetch });

    const button = await within(await screen.findByRole('banner')).findByRole('link', {
      name: 'Settings',
    });
    expect(button.getAttribute('href')).toBe('/plant-a/settings/roles');

    cleanup();
    // The permissions draw the Reports entry, which needs one, and no settings target: once the
    // entry shows, the viewer's answer has arrived and a Settings button would show by then too.
    const neither = api(['core.article:read', 'reports.report:read'], ['core.article:read']);
    renderShellAt('/plant-a/articles', [...shellModules, reports], { fetch: neither.fetch });
    const sidebar = await screen.findByRole('navigation', { name: 'Main' });
    expect(await within(sidebar).findByRole('link', { name: 'Reports' })).toBeDefined();
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Settings' })).toBeNull();
  });

  it('ADR0092 a plant admin finds no People in plant settings, and the main sidebar has no Administration group', async () => {
    const { fetch } = api(['core.user:read', 'core.role:read', 'core.roleAssignment:manage']);
    renderShellAt('/plant-a/articles', shellModules, { fetch });

    const button = await within(await screen.findByRole('banner')).findByRole('link', {
      name: 'Settings',
    });
    expect(button.getAttribute('href')).toBe('/plant-a/settings/plant');
    const sidebar = screen.getByRole('navigation', { name: 'Main' });
    expect(within(sidebar).queryByText('Administration')).toBeNull();
    expect(linksIn(sidebar).map(([label]) => label)).not.toContain('People');
    expect(linksIn(sidebar).map(([label]) => label)).not.toContain('Users');
  });

  it("E06 a plant admin, who manages the plant's roles, finds Plant, Machines, Equipment groups and Calendars in plant settings (#767, ADR 0092)", async () => {
    const { fetch } = api([
      'core.user:read',
      'core.roleAssignment:manage',
      'core.equipment:read',
      'core.equipmentGroup:read',
      'core.calendar:read',
    ]);
    renderShellAt('/plant-a/articles', shellModules, { fetch });

    const button = await within(await screen.findByRole('banner')).findByRole('link', {
      name: 'Settings',
    });
    await waitFor(() => expect(button.getAttribute('href')).toBe('/plant-a/settings/plant'));
    await userEvent.click(button);
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(settings).slice(0, 4)).toEqual([
        ['Plant', '/plant-a/settings/plant'],
        ['Machines', '/plant-a/settings/machines'],
        ['Equipment groups', '/plant-a/settings/equipment-groups'],
        ['Calendars', '/plant-a/settings/calendars'],
      ]),
    );
  });

  it('#72 a calendar reader can open Calendars without managing plant roles', async () => {
    const { fetch } = api(['core.user:read', 'core.calendar:read']);
    renderShellAt('/plant-a/settings/users', shellModules, { fetch });
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(settings)).toContainEqual(['Calendars', '/plant-a/settings/calendars']),
    );
  });

  it('E06 a planner without equipment or calendar read sees neither Machines, Equipment groups nor Calendars', async () => {
    const { fetch } = api(['core.user:read', 'planning.productionOrder:read']);
    renderShellAt('/plant-a/settings/users', shellModules, { fetch });

    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() => expect(linksIn(settings).length).toBeGreaterThan(0));
    expect(linksIn(settings).map(([label]) => label)).not.toContain('Machines');
    expect(linksIn(settings).map(([label]) => label)).not.toContain('Calendars');
    expect(linksIn(settings).map(([label]) => label)).not.toContain('Equipment groups');
  });

  it("#983 Equipment groups shows to a holder of core.equipmentGroup:read, not to one who only manages the plant's roles", async () => {
    const reader = api(['core.user:read', 'core.equipmentGroup:read']);
    renderShellAt('/plant-a/settings/users', shellModules, { fetch: reader.fetch });
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(settings)).toContainEqual([
        'Equipment groups',
        '/plant-a/settings/equipment-groups',
      ]),
    );

    cleanup();
    const manager = api(['core.user:read', 'core.roleAssignment:manage']);
    renderShellAt('/plant-a/settings/users', shellModules, { fetch: manager.fetch });
    const managed = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(managed)).toContainEqual(['Plant', '/plant-a/settings/plant']),
    );
    expect(linksIn(managed).map(([label]) => label)).not.toContain('Calendars');
    expect(linksIn(managed).map(([label]) => label)).not.toContain('Equipment groups');
  });

  it("#991 Machines shows to a holder of core.equipment:read, not to one who only manages the plant's roles", async () => {
    const reader = api(['core.user:read', 'core.equipment:read']);
    renderShellAt('/plant-a/settings/people', shellModules, { fetch: reader.fetch });
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(settings)).toContainEqual(['Machines', '/plant-a/settings/machines']),
    );

    cleanup();
    const manager = api(['core.user:read', 'core.roleAssignment:manage']);
    renderShellAt('/plant-a/settings/people', shellModules, { fetch: manager.fetch });
    const managed = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(managed)).toContainEqual(['Plant', '/plant-a/settings/plant']),
    );
    expect(linksIn(managed).map(([label]) => label)).not.toContain('Machines');
  });

  it('E06-S07 Warehouses needs company warehouse read access, even for an integration manager', async () => {
    const admin = api([], ['core.role:read', 'core.warehouse:read']);
    renderShellAt('/plant-a/settings/roles', shellModules, { fetch: admin.fetch });
    const settings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() =>
      expect(linksIn(settings)).toContainEqual(['Warehouses', '/plant-a/settings/warehouses']),
    );

    cleanup();
    const reader = api(['core.warehouse:read'], ['core.role:read', 'core.integration:manage']);
    renderShellAt('/plant-a/settings/roles', shellModules, { fetch: reader.fetch });
    const readerSettings = await screen.findByRole('navigation', { name: 'Plant A settings' });
    await waitFor(() => expect(linksIn(readerSettings).length).toBeGreaterThan(0));
    expect(linksIn(readerSettings).map(([label]) => label)).not.toContain('Warehouses');
  });
});
