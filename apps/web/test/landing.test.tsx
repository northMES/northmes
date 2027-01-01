// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { shellModules } from '../src/modules.ts';
import { alexEmail, fakeSession } from './auth/fake-session.ts';
import {
  companies,
  companyId,
  fakeApi,
  linksIn,
  modulesFor,
  Refusal,
  renderShellAt,
  unreachable,
  viewer,
} from './settings-fixtures.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.title = '';
});

// Fictional data: Acme AB with Plant A and Plant B, and Nordic Steel with Plant N.

const nordicId = '019a0000-0000-7000-8000-0000000bc3e0';

const nordic = {
  __typename: 'Company',
  id: nordicId,
  slug: 'nordic',
  dataLanguage: null,
  name: 'Nordic Steel',
  plants: [
    {
      __typename: 'Plant',
      id: '019a0000-0000-7000-8000-00000000b1a0',
      slug: 'plant-n',
      name: 'Plant N',
    },
  ],
};

/** coreCompanies: Acme AB with the plants of `slugs` among Plant A and Plant B, and `others`. */
function companiesWith(slugs: readonly string[], others: readonly object[] = []) {
  const [acme] = companies().coreCompanies;
  return {
    coreCompanies: [
      { ...acme, plants: acme?.plants.filter(({ slug }) => slugs.includes(slug)) ?? [] },
      ...others,
    ],
  };
}

/** The fake API of a user with these companies, who holds companyPermissions at Acme AB. */
function api(answer: () => unknown, companyPermissions: readonly string[] = []) {
  return fakeApi({
    CoreCompanies: answer,
    CoreViewer: ({ companyId: asked }) => viewer([], asked === companyId ? companyPermissions : []),
  });
}

/** Permissions that give a Company admin of Acme AB the Users and Roles pages of its settings. */
const companyAdmin = ['core.role:read', 'core.user:read'];

it('shows and announces the Plants load error when time zones are unavailable', async () => {
  const { fetch } = fakeApi({
    CoreCompanies: () => companiesWith([]),
    CoreViewer: () => viewer([], ['core.plant:create']),
    CorePlantTimeZones: () => unreachable,
  });
  renderShellAt(`/settings/${companyId}/core/plants`, shellModules, { fetch });
  const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 15000 });
  expect(retry.parentElement?.textContent).toContain('Could not load plants.');
  await screen.findByText('Could not load plants.', { selector: '#announcer-assertive' });
});

async function submitFirstPlant(failure: 'create' | 'refresh' | 'masked') {
  const inputs: unknown[] = [];
  const { fetch } = fakeApi({
    CoreCompanies: () => (inputs.length && failure === 'refresh' ? unreachable : companiesWith([])),
    CoreViewer: () => viewer([], ['core.plant:create']),
    CorePlantTimeZones: () => ({ corePlantTimeZones: ['UTC'] }),
    CoreCreatePlant: ({ input }) => {
      inputs.push(input);
      if (failure === 'masked' && inputs.length === 1)
        return new Refusal({
          message: 'Unexpected error.',
          extensions: { code: 'INTERNAL_SERVER_ERROR', errorCode: 'core.internal' },
        });
      return failure === 'create' && inputs.length === 1
        ? unreachable
        : { coreCreatePlant: nordic.plants[0] };
    },
  });
  renderShellAt(`/settings/${companyId}/core/plants`, shellModules, { fetch });
  const user = userEvent.setup();
  const name = await screen.findByLabelText(/Plant name/, {}, { timeout: 15000 });
  await user.type(name, 'Plant N');
  await user.type(screen.getByLabelText(/Slug/), 'plant-n');
  await user.selectOptions(screen.getByLabelText('Time zone'), 'UTC');
  fireEvent.change(screen.getByLabelText('Production day start'), { target: { value: '06:00' } });
  const button = screen.getByRole('button', { name: 'Create plant' });
  if (failure === 'refresh') {
    const form = (button as HTMLButtonElement).form;
    if (!form) throw new Error('Missing plant form');
    fireEvent.submit(form);
    fireEvent.submit(form);
  } else {
    await user.click(button);
  }
  return { inputs, user, name };
}

describe('the landing at /', () => {
  it('E05-S15 the only plant opens under its company and sends both slugs to the API', async () => {
    const { fetch, seen } = api(() => ({ coreCompanies: [nordic] }));
    const router = renderShellAt('/', shellModules, {
      companyScoped: true,
      fetch: async (url, init) =>
        new URL(String(url), location.origin).searchParams.get('plant') === 'nordic/plant-n'
          ? modulesFor(nordic.plants[0])
          : fetch(url, init),
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/nordic/plant-n'));
    await waitFor(() =>
      expect(seen).toContainEqual(
        expect.objectContaining({ operationName: 'CoreViewer', plant: 'nordic/plant-n' }),
      ),
    );
  });

  it('E05-S15 failed refresh keeps the confirmation and offers reload without another create', async () => {
    const { inputs } = await submitFirstPlant('refresh');
    const main = within(screen.getByRole('main'));
    await main.findByText('Plant N created. Reload to see it.');
    expect(inputs).toHaveLength(1);
    expect(main.queryByRole('button', { name: 'Create plant' })).toBeNull();
    expect(main.getByRole('button', { name: 'Reload' })).toBeDefined();
  });
  it.each(['create', 'masked'] as const)(
    'E05-S15 an unconfirmed response locks the values until the same request succeeds: %s',
    async (failure) => {
      const { inputs, user, name } = await submitFirstPlant(failure);
      const retry = await screen.findByRole('button', { name: 'Retry creation' });
      await waitFor(() =>
        expect(document.getElementById('announcer-polite')?.textContent).toContain(
          'Creation is unconfirmed.',
        ),
      );
      await user.type(name, 'changed');
      expect((name as HTMLInputElement).value).toBe('Plant N');
      await user.click(retry);
      await within(screen.getByRole('main')).findByText('Plant N created.');
      expect(inputs).toEqual([expect.objectContaining({ id: expect.any(String) }), inputs[0]]);
      await waitFor(() =>
        expect(document.getElementById('announcer-polite')?.textContent).toBe('Plant N created.'),
      );
    },
  );
  it('E05-S15 one plant still opens if the empty company permission read fails', async () => {
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith(['plant-a'], [{ ...nordic, plants: [] }]),
      CoreViewer: ({ companyId: asked }) => (asked === nordicId ? unreachable : viewer([], [])),
    });
    const router = renderShellAt('/', shellModules, { fetch });
    await waitFor(() => expect(router.state.location.pathname).toBe('/plant-a'));
  });
  it('E05-S15 one plant elsewhere keeps the first plant link reachable', async () => {
    const { fetch } = api(() => companiesWith([], [nordic]), ['core.plant:create']);
    renderShellAt('/', shellModules, { fetch });
    await screen.findByRole('link', { name: 'Create first plant for Acme AB' });
    expect(screen.getByRole('link', { name: 'Plant N' }).getAttribute('href')).toBe('/plant-n');
  });
  it('E05-S15 a plant grant cannot open the company Plants form by deep link', async () => {
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith(['plant-a']),
      CoreViewer: () => viewer(['core.plant:create'], []),
    });
    renderShellAt(`/settings/${companyId}/core/plants`, shellModules, { fetch });
    await screen.findByRole('heading', { name: 'No access to Plants' }, { timeout: 15000 });
    expect(screen.queryByRole('button', { name: 'Create plant' })).toBeNull();
    expect(document.title).toBe('No access to Plants · Acme AB · NorthMES');
  });
  it('E05-S15 a company creator can add the first plant from /', async () => {
    const { fetch } = api(() => companiesWith([]), ['core.plant:create']);
    renderShellAt('/', shellModules, { fetch });
    expect(
      (await screen.findByRole('link', { name: 'Create first plant for Acme AB' })).getAttribute(
        'href',
      ),
    ).toBe(`/settings/${companyId}/core/plants`);
  });

  it('#89 links General from the company picker with a company permission and no plant header', async () => {
    const { fetch, seen } = api(
      () => companiesWith(['plant-a'], [nordic]),
      ['core.settings:manage'],
    );
    renderShellAt('/', shellModules, { fetch });
    const link = await screen.findByRole('link', { name: 'Acme AB settings' });
    expect(link.getAttribute('href')).toBe(coreLinks.settings.general({ plant: 'plant-a' }).href);
    expect(seen).toContainEqual({
      operationName: 'CoreViewer',
      variables: { companyId },
      plant: null,
    });
    expect(screen.queryByRole('link', { name: 'Nordic Steel settings' })).toBeNull();
  });

  it('ADR0066 two plants show the plant list at /: the h1 Your plants and an h2 per company with its plants', async () => {
    const { fetch } = api(() => companiesWith(['plant-a', 'plant-b'], [nordic]));
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Your plants' }),
    ).toBeDefined();
    expect(document.title).toBe('Your plants · NorthMES');
    const acme = await within(main).findByRole('list', { name: 'Acme AB' });
    expect(linksIn(acme)).toEqual([
      ['Plant A', coreLinks.dashboard({ plant: 'plant-a' }).href],
      ['Plant B', coreLinks.dashboard({ plant: 'plant-b' }).href],
    ]);
    expect(linksIn(within(main).getByRole('list', { name: 'Nordic Steel' }))).toEqual([
      ['Plant N', coreLinks.dashboard({ plant: 'plant-n' }).href],
    ]);
    expect(within(main).getByRole('heading', { level: 2, name: 'Acme AB' })).toBeDefined();
    expect(screen.queryByRole('heading', { level: 1, name: 'Page not found' })).toBeNull();
  });

  it("ADR0066 without a module with sidebar entries, each plant link on the plant list opens the plant's root", async () => {
    const { fetch } = api(() => companiesWith(['plant-a', 'plant-b']));
    renderShellAt('/', [], { fetch });

    const acme = await screen.findByRole('list', { name: 'Acme AB' });
    expect(linksIn(acme)).toEqual([
      ['Plant A', '/plant-a'],
      ['Plant B', '/plant-b'],
    ]);
  });

  it("#876 the plant list links each company's settings, its first page the user may open under its first plant, where the user has one", async () => {
    const { fetch } = api(() => companiesWith(['plant-a'], [nordic]), companyAdmin);
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    await within(main).findByRole('list', { name: 'Acme AB' });
    expect(
      (await within(main).findByRole('link', { name: 'Acme AB settings' })).getAttribute('href'),
    ).toBe(coreLinks.settings.users({ plant: 'plant-a' }).href);
    expect(within(main).queryByRole('link', { name: 'Nordic Steel settings' })).toBeNull();
  });

  it('ADR0092 the plant list links the company settings of a user who reads users only at its first plant, to Users', async () => {
    const [acme] = companies().coreCompanies;
    const plantA = acme?.plants[0]?.id ?? '';
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith(['plant-a', 'plant-b']),
      CoreViewer: () => viewer([], [], { [plantA]: ['core.user:read'] }),
    });
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    expect(
      (await within(main).findByRole('link', { name: 'Acme AB settings' })).getAttribute('href'),
    ).toBe(coreLinks.settings.users({ plant: 'plant-a' }).href);
  });

  it('ADR0092 the plant list links the company settings of a user who reads users only at a later plant, to Users under that plant', async () => {
    const [acme] = companies().coreCompanies;
    const plantB = acme?.plants[1]?.id ?? '';
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith(['plant-a', 'plant-b']),
      CoreViewer: () => viewer([], [], { [plantB]: ['core.user:read'] }),
    });
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    expect(
      (await within(main).findByRole('link', { name: 'Acme AB settings' })).getAttribute('href'),
    ).toBe(coreLinks.settings.users({ plant: 'plant-b' }).href);
  });

  // The target size of the plant and settings links (WCAG 2.5.8) is read from the boxes the browser
  // lays out in e2e/design-rules.spec.ts.

  it('ADR0066 one plant and no company settings page redirects / to that plant', async () => {
    const { fetch } = api(() => companiesWith(['plant-a']));
    const router = renderShellAt('/', shellModules, { fetch });

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(coreLinks.dashboard({ plant: 'plant-a' }).href),
    );
  });

  it("#876 one plant redirects / to that plant without reading the company's permissions, so a failed read of them cannot hold the user back", async () => {
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith(['plant-a']),
      CoreViewer: () => unreachable,
    });
    const router = renderShellAt('/', shellModules, { fetch });

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(coreLinks.dashboard({ plant: 'plant-a' }).href),
    );
  });

  it('ADR0066 one plant and a company settings page redirects / to that plant too (#872)', async () => {
    const { fetch } = api(() => companiesWith(['plant-a']), companyAdmin);
    const router = renderShellAt('/', shellModules, { fetch });

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(coreLinks.dashboard({ plant: 'plant-a' }).href),
    );
  });

  it("#876 one plant at Acme AB and a company settings page at Nordic Steel, which has no plant, redirects / to the plant: the company's pages sit under its plants", async () => {
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith(['plant-a'], [{ ...nordic, plants: [] }]),
      CoreViewer: ({ companyId: asked }) => viewer([], asked === nordicId ? companyAdmin : []),
    });
    const router = renderShellAt('/', shellModules, { fetch });

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(coreLinks.dashboard({ plant: 'plant-a' }).href),
    );
  });

  it('ADR0066 with several plants the landing asks the user to pick the plant to work in (#872)', async () => {
    const { fetch } = api(() => companiesWith(['plant-a', 'plant-b']));
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    await within(main).findByRole('heading', { level: 1, name: 'Your plants' });
    expect(within(main).getByText('Pick the plant to work in.')).toBeDefined();
  });

  it("#876 no plant and a company settings page says that no plant is assigned yet: the company's pages sit under its plants", async () => {
    const { fetch } = fakeApi({
      CoreCompanies: () => companiesWith([], [{ ...nordic, plants: [] }]),
      CoreViewer: () => viewer([], companyAdmin),
    });
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    expect(await within(main).findByText('No plant is assigned to you yet.')).toBeDefined();
    expect(within(main).queryByRole('link')).toBeNull();
  });

  it('ADR0066 no plant and no company settings page says that no plant is assigned yet', async () => {
    const { fetch } = api(() => ({ coreCompanies: [] }));
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    expect(await within(main).findByText('No plant is assigned to you yet.')).toBeDefined();
    expect(within(main).getByRole('heading', { level: 1, name: 'Your plants' })).toBeDefined();
    expect(within(main).queryByRole('link')).toBeNull();
  });

  it('ADR0066 the page without a plant has the account menu, so the user can sign out', async () => {
    const { fetch } = api(() => ({ coreCompanies: [] }));
    renderShellAt('/', shellModules, { fetch });

    await screen.findByText('No plant is assigned to you yet.');
    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: /Alex Lund/ }),
    ).toBeDefined();
  });

  it('ADR0066 a failed read of the plants at / shows the error panel with Try again, and the account menu', async () => {
    const { fetch } = fakeApi({ CoreCompanies: () => unreachable });
    renderShellAt('/', shellModules, { fetch });

    const main = await screen.findByRole('main');
    expect(await within(main).findByRole('button', { name: 'Try again' })).toBeDefined();
    expect(within(main).getByRole('heading', { level: 1 })).toBeDefined();
    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: /Alex Lund/ }),
    ).toBeDefined();
  });

  it('ADR0066 a viewer without a session who opens / gets the sign-in page with / as the return path', async () => {
    const { fetch } = api(() => companiesWith(['plant-a', 'plant-b']));
    const router = renderShellAt('/', shellModules, {
      fetch,
      session: fakeSession({ signedIn: false }),
    });

    await screen.findByRole('heading', { level: 1, name: 'Sign in to NorthMES' });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(router.state.location.search).toEqual({ redirect: '/' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('#648 signing in at /sign-in without a return path lands on Your plants, not Page not found', async () => {
    const user = userEvent.setup();
    const { fetch } = api(() => companiesWith(['plant-a', 'plant-b']));
    renderShellAt('/sign-in', shellModules, { fetch, session: fakeSession({ signedIn: false }) });

    await user.type(await screen.findByLabelText('Email'), alexEmail);
    await user.type(screen.getByLabelText('Password'), 'correct horse');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Your plants' })).toBeDefined();
    expect(screen.queryByRole('heading', { level: 1, name: 'Page not found' })).toBeNull();
  });
});
