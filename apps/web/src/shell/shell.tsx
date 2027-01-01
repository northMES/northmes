// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type ApolloClient, ApolloLink } from '@apollo/client';
import { ApolloProvider, useQuery } from '@apollo/client/react';
import { reservedPlantSlugs } from '@northmes/core-contracts';
import {
  ContributionsProvider,
  createNorthmesClient,
  createShellRoutes,
  type NorthmesClientAuth,
  ShellProvider,
  settingsHref,
} from '@northmes/web-sdk';
import {
  createRoute,
  createRouter,
  defaultParseSearch,
  type HistoryState,
  Outlet,
  type RouterHistory,
  redirect,
  useParams,
  useRouter,
  useRouterState,
  useSearch,
} from '@tanstack/react-router';
import {
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Subject, takeUntil, throwError } from 'rxjs';
import type { AuthSession } from '../auth/auth-session.ts';
import { returnPathOf, signInPath, signInSearch } from '../auth/sign-in-link.ts';
import { SignInScreen } from '../auth/sign-in-screen/index.ts';
import { ExamplePlant } from '../example-plant.ts';
import { PlantsScreen } from '../modules/core/index.ts';
import type { ShellModule } from '../modules.ts';
import { PlantAccessContext } from '../plant-access.ts';
import {
  type Crumb,
  PageFrame,
  PageFrameTopBar,
  type PageFrameTopBarValue,
} from '../ui/components/page-frame/index.ts';
import { SkipLink } from '../ui/components/skip-link/index.ts';
import { announceWhileVisible } from '../ui/lib/announce.ts';
import { DataLanguageProvider } from '../ui/lib/data-language.ts';
import { PlantFormatsPending } from '../ui/lib/plant-formats-pending.ts';
import { ReconnectContext } from '../ui/lib/reconnect.ts';
import { applyStoredTheme } from '../ui/lib/theme.ts';
import { useIsMobile } from '../ui/lib/use-mobile.ts';
import { Button } from '../ui/primitives/button.tsx';
import { SidebarInset, SidebarProvider } from '../ui/primitives/sidebar.tsx';
import { CoreCompanies, type ShellCompany } from './companies.graphql.ts';
import { plantsPath } from './plants-link.ts';
import { type PageGroup, PageGroupsProvider, ShellAllPages } from './shell-all-pages.tsx';
import { ShellHelpMenu } from './shell-help-menu.tsx';
import { createLandingRoute, PlantFreeFrame } from './shell-landing.tsx';
import { ShellNotFound } from './shell-not-found.tsx';
import {
  allPagesHref,
  allPagesPath,
  companyPageReadsAt,
  companySettingsEntries,
  companySettingsEntryAt,
  entryAt,
  firstHref,
  groupAt,
  isCore,
  isSettingsLanding,
  isSettingsPage,
  mainId,
  menuLinks,
  moduleOfPath,
  plantHome,
  plantOf,
  plantSettingsLinks,
  settingsGroupsOf,
  shownTo,
  sidebarId,
  sidebarLinks,
  useFocusPageHeading,
} from './shell-pages.ts';
import { PageMounted, ShellRouteError } from './shell-route-error.tsx';
import {
  SettingsLandingProvider,
  type SettingsLandingState,
  ShellSettingsLanding,
} from './shell-settings-landing.tsx';
import {
  type SettingsGroup,
  ShellSettingsLayout,
  ShellSettingsNav,
  settingsContentId,
} from './shell-settings-nav.tsx';
import { ShellSidebar } from './shell-sidebar.tsx';
import { type SettingsButtonTarget, ShellTopBar } from './shell-top-bar.tsx';
import { ShellUnknownPlant } from './shell-unknown-plant.tsx';
import type { ShellUser } from './shell-user-menu.tsx';
import { usePlantFormats } from './use-plant-formats.ts';
import { CoreViewer } from './viewer.graphql.ts';

export interface ShellRouterOptions {
  /** Single-segment routes are only for hosts with installation-wide plant slugs. */
  readonly companyScoped?: boolean;
  /** The viewer's session: the plant routes need one, and every API request carries its JWT. */
  readonly session: AuthSession;
  /** The URL of the API, from config.json. Without one, the API is on the page's origin. */
  readonly apiUrl?: string;
  /** Replaces the browser history, for tests. */
  readonly history?: RouterHistory;
  /** Replaces fetch for the plant bootstrap and Apollo clients in tests. */
  readonly fetch?: typeof globalThis.fetch;
  /**
   * Opens the return path once the user signed in. main.tsx loads it with a full page load, so the
   * boot runs again with the session and loads the plugins (ADR 0075). Without it the router
   * navigates in place.
   */
  readonly onSignedIn?: (href: string) => void;
}

/** The user menu's user while the session has none, which the plant routes' guard prevents. */
const nobody: ShellUser = { name: 'Not signed in', username: '' };

/**
 * Creates the web's router, once at boot: each module's routes under /$company/$plant, each module's
 * settingsRoutes under /$company/$plant/settings with the settings landing, the landing at
 * /, which sends the user on or lists their plants (ADR 0066), and the sign-in page at /sign-in.
 * The $plant route renders the D2 shell, and ShellProvider and the Apollo client of the plant in
 * the URL around the screen; the company's settings pages render in it with the client that names
 * no plant. A viewer without a session who opens a plant or settings page, or
 * the landing, goes to sign-in with the page as the return path, and so does one whose request the
 * API refuses with 401, or with core.password_change_required, whose session ends first.
 */
export function createShellRouter(
  modules: readonly ShellModule[],
  { session, apiUrl, history, fetch, onSignedIn, companyScoped = true }: ShellRouterOptions,
) {
  const toSignIn = async (
    search: { redirect?: string; signedOut?: true },
    state: SignInState = {},
  ) => {
    await router.navigate({ to: signInPath, search, state: state as HistoryState });
    await companiesClient.clearStore();
  };
  // Whether a refusal for a password change is ending the session. The user stays signed in until
  // the API has answered the sign-out, so a guard on the user alone would let the requests refused
  // meanwhile end it again.
  let endingSession = false;
  const auth = {
    token: () => session.token(),
    onUnauthenticated: () => {
      // The first refused request ends the session; the requests refused with it follow it.
      if (session.user() === undefined) return;
      session.forget();
      // The URL keeps only the return path (SO1); the history entry says the session ended.
      void toSignIn({ redirect: router.state.location.href }, { sessionEnded: true });
    },
    onPasswordChangeRequired: () => {
      // The user signed in with a temporary password and must set a new one, as after an admin's
      // reset: only the temporary password lets them, so the session ends and they sign in with it
      // again, which leads to the new password step and then back to this page (issue #416).
      // The first refused request ends the session; the requests refused with it follow it.
      if (endingSession || session.user() === undefined) return;
      endingSession = true;
      const redirect = router.state.location.href;
      void session
        .signOut()
        .then(() => toSignIn({ redirect }, { sessionEnded: true }))
        .finally(() => {
          endingSession = false;
        });
    },
  };
  // The user's companies and plants are the same at every plant, so one client without a plant
  // reads them, and its cache serves every plant switch. The company's settings pages read and
  // write through it too, with the company in their variables (ADR 0066).
  const companiesClient = createNorthmesClient({ apiUrl, fetch, auth });
  const signOut = async () => {
    await session.signOut();
    await toSignIn({ signedOut: true });
  };
  // The user's own choice of the main sidebar, kept while a page without a plant, such as the
  // landing, replaces the plant's layout, so coming back returns it (ADR 0066).
  const sidebarChoice: SidebarChoice = { open: true };
  const ordered = [...modules].sort((a, b) => a.order - b.order);
  const signedIn = ({ location }: { readonly location: { readonly href: string } }) => {
    if (session.user() === undefined) {
      throw redirect({ to: signInPath, search: { redirect: location.href } });
    }
  };
  const routeTree = createShellRoutes({
    companyScoped,
    reservedSlugs: reservedPlantSlugs,
    modules: modules.map(({ module }) => module),
    plantComponent: () => (
      <PlantLayout
        auth={auth}
        apiUrl={apiUrl ?? ''}
        fetch={fetch ?? globalThis.fetch}
        modules={ordered}
        companiesClient={companiesClient}
        session={session}
        onSignOut={signOut}
        sidebarChoice={sidebarChoice}
      />
    ),
    plantBeforeLoad: signedIn,
    settingsIndexComponent: ShellSettingsLanding,
    plantShellRoutes: (plantRoute) => [
      createRoute({
        getParentRoute: () => plantRoute,
        path: allPagesPath,
        component: ShellAllPages,
      }),
    ],
    outsidePlantRoutes: (rootRoute) => [
      createRoute({
        getParentRoute: () => rootRoute,
        path: plantsPath,
        beforeLoad: signedIn,
        component: () => (
          <PlantFreeFrame modules={ordered} user={session.user() ?? nobody} onSignOut={signOut}>
            <ApolloProvider client={companiesClient}>
              <PlantsScreen />
            </ApolloProvider>
          </PlantFreeFrame>
        ),
      }),
      createLandingRoute(rootRoute, {
        modules: ordered,
        client: companiesClient,
        beforeLoad: signedIn,
        user: () => session.user() ?? nobody,
        onSignOut: signOut,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: signInPath,
        validateSearch: signInSearch,
        component: () => <SignInPage session={session} onSignedIn={onSignedIn} />,
      }),
    ],
  });
  const router = createRouter({
    routeTree,
    history,
    parseSearch(raw) {
      const search = defaultParseSearch(raw);
      // Shared links carry plain search text. JSON parsing can turn an order
      // number into a rounded number, boolean, null, array or object.
      if ('q' in search && typeof search.q !== 'string') {
        const values = new URLSearchParams(raw).getAll('q');
        if (values.length === 1) return { ...search, q: values[0] };
      }
      return search;
    },
    // Both render in the nearest layout, the plant's, settings included (shell-306, NF1, NF3).
    defaultNotFoundComponent: () => <ShellNotFound modules={ordered} />,
    defaultErrorComponent: (props) => <ShellRouteError {...props} modules={ordered} />,
  });
  return router;
}

/** What the history entry of the sign-in page carries: whether the API ended the tab's session. */
interface SignInState {
  readonly sessionEnded?: boolean;
}

/**
 * The sign-in route's component: the sign-in page, which leads to the return path once signed in,
 * and says the session ended when a refused request sent the tab there (shell-306, SO1).
 */
function SignInPage({
  session,
  onSignedIn,
}: {
  readonly session: AuthSession;
  readonly onSignedIn: ShellRouterOptions['onSignedIn'];
}) {
  const search = signInSearch(useSearch({ strict: false }));
  const state = useRouterState({ select: ({ location }) => location.state as SignInState });
  const router = useRouter();
  return (
    <SignInScreen
      session={session}
      signedOut={search.signedOut === true}
      sessionEnded={state.sessionEnded === true}
      onSignedIn={() => {
        const href = returnPathOf(search, window.location.origin);
        if (onSignedIn) onSignedIn(href);
        else void router.navigate({ href });
      }}
    />
  );
}

/**
 * The plant's first page the user may open: the first entry of the main sidebar that shows, the
 * modules by their order. An entry that needs a permission counts only once the permissions say the
 * user holds it.
 */
function firstOpenPage(
  modules: readonly ShellModule[],
  plant: string,
  permissions: ReadonlySet<string> | undefined,
): { label: string; href: string } | undefined {
  const entry = modules.flatMap(sidebarLinks).find(shownTo(permissions));
  return entry === undefined ? undefined : { label: entry.label, href: entry.link({ plant }).href };
}

/**
 * The crumbs the shell puts before a page's own (ADR 0067): the company, as text, when the user's
 * plants span two or more companies; the plant by its name, or its slug until the plants load,
 * linked to the plant's first page; then the module of the page, linked to its first entry, or on
 * a settings page the Settings crumb, linked to the settings landing, which leads on to the first
 * settings page the user may open (ADR 0066, #876); the landing itself adds none, since its own
 * crumb is Settings. Core's pages sit at the plant root and have no module crumb (ADR 0074). A
 * page in a nested group, as Articles in Master data, adds the group's crumb, as text, since the
 * group has no page. A crumb whose page is the one on screen is plain text.
 */
function shellTrail(
  modules: readonly ShellModule[],
  plant: string,
  companies: readonly ShellCompany[],
  pathname: string,
  inSettings: boolean,
  live: boolean,
): readonly Crumb[] {
  const crumb = (label: string, href: string | undefined): Crumb =>
    href === undefined || href === pathname
      ? { label }
      : { label, href, ...(live && { search: { source: 'plant' } }) };
  const found = plantOf(companies, plant);
  const spansCompanies = companies.filter(({ plants }) => plants.length > 0).length > 1;
  const head = [
    ...(found !== undefined && spansCompanies ? [{ label: found.company.name }] : []),
    crumb(found?.plant.name ?? plant, plantHome(modules, plant)),
  ];
  if (inSettings) {
    return isSettingsLanding(plant, pathname)
      ? head
      : [...head, crumb('Settings', settingsHref(plant))];
  }
  const current = moduleOfPath(modules, plant, pathname);
  const group = groupAt(current, plant, pathname);
  return [
    ...head,
    ...(current === undefined || isCore(current)
      ? []
      : [crumb(current.label, firstHref(current, plant))]),
    ...(group === undefined ? [] : [{ label: group.label }]),
  ];
}

/** The user's own choice of the main sidebar, open or the rail, for the router's life. */
interface SidebarChoice {
  open: boolean;
}

/**
 * The open state of the main sidebar (ADR 0066): the user's own choice, except on a settings page,
 * where it collapses to the rail on its own. Leaving settings, plant or company, returns it to the
 * user's choice, which the router keeps; an expand on a settings page lasts until the user leaves
 * settings. The collapse moves no focus.
 */
function useSidebarOpen(inSettings: boolean, choice: SidebarChoice) {
  const [own, setOwnState] = useState(choice.open);
  const setOwn = (next: boolean) => {
    choice.open = next;
    setOwnState(next);
  };
  const [visit, setVisit] = useState({ inSettings, open: false });
  // Entering or leaving settings starts a new visit, collapsed.
  if (visit.inSettings !== inSettings) setVisit({ inSettings, open: false });
  const open = inSettings ? visit.inSettings === inSettings && visit.open : own;
  const onOpenChange = (next: boolean) => {
    if (inSettings) setVisit({ inSettings, open: next });
    else setOwn(next);
  };
  return { open, onOpenChange };
}

function PlantFormatNotice({
  failed,
  verified,
  locked,
  retry,
}: {
  failed: boolean;
  verified: boolean;
  locked: boolean;
  retry: () => void;
}) {
  const message = locked
    ? 'Editing is paused until the plant at this address is verified.'
    : failed
      ? verified
        ? 'Could not refresh plant formats. Your last verified formats are still in use.'
        : 'Could not verify the date, time and number formats for this plant.'
      : 'Loading plant formats…';
  useEffect(() => {
    if (failed) return announceWhileVisible(message);
    let dismiss: (() => void) | undefined;
    const timer = setTimeout(() => {
      dismiss = announceWhileVisible(message);
    }, 500);
    return () => {
      clearTimeout(timer);
      dismiss?.();
    };
  }, [failed, message]);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <p>{message}</p>
      {failed && (
        <Button type="button" onClick={retry}>
          Retry plant formats
        </Button>
      )}
    </div>
  );
}

// A portal can render a page action outside the inert subtree. Capture its
// events in the React tree too, including a form's implicit submit.
function blockEdit(event: SyntheticEvent) {
  const target = event.target;
  if (
    event.type !== 'submit' &&
    target instanceof Element &&
    target.closest('[role="dialog"], [role="alertdialog"]')
  ) {
    if ('key' in event && (event.key === 'Escape' || event.key === 'Tab')) return;
    if (target.closest('[data-dialog-dismiss]')) return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function usePlantClient(
  plant: string,
  id: string | undefined,
  locked: boolean,
  companiesClient: ApolloClient,
  auth: Required<NorthmesClientAuth>,
  apiUrl: string,
  fetch: typeof globalThis.fetch,
) {
  // Bind the first client to the verified ID, then replace its entire cache
  // if the address changes owner.
  function open() {
    let status: 'active' | 'paused' | 'retired' = 'active';
    let writes = new Subject<never>();
    const client = createNorthmesClient({
      plant,
      auth,
      apiUrl: apiUrl || undefined,
      fetch,
    });
    const guard = new ApolloLink((operation, forward) => {
      const probe =
        operation.operationType === 'query' &&
        operation.getContext().fetchOptions?.northmesConnectionProbe === true;
      if (status === 'retired' || (status === 'paused' && !probe))
        return throwError(() => new Error('Plant identity is no longer verified.'));
      const response = forward(operation);
      // Unsubscribe before Apollo processes a late result, even if the
      // transport ignores cancellation. A resumed client gets a new notifier.
      return operation.operationType === 'mutation' ? response.pipe(takeUntil(writes)) : response;
    });
    client.setLink(guard.concat(client.link));
    return {
      plant,
      id,
      client,
      guard,
      setStatus: (next: typeof status) => {
        if (next === status) return;
        status = next;
        if (next === 'active') writes = new Subject<never>();
        else writes.error(new DOMException('Plant identity changed.', 'AbortError'));
      },
    };
  }
  const [scope, setScope] = useState(open);
  if (scope.plant !== plant || (scope.id !== undefined && scope.id !== id)) {
    setScope(open());
  } else if (scope.id !== id) {
    setScope({ ...scope, id });
  }
  const { setStatus, client, guard } = scope;
  // Company settings under this plant use the shared, plant-free client.
  // Guard its writes for this visit, leaving directory retries independent.
  useLayoutEffect(() => {
    const link = companiesClient.link;
    companiesClient.setLink(
      ApolloLink.split(
        (operation) => operation.operationType === 'mutation',
        guard.concat(link),
        link,
      ),
    );
    return () => companiesClient.setLink(link);
  }, [companiesClient, guard]);
  useLayoutEffect(() => {
    setStatus(locked ? 'paused' : 'active');
    return () => setStatus('retired');
  }, [setStatus, locked]);
  useEffect(
    () => () => {
      void client.clearStore();
    },
    [client],
  );
  return client;
}

interface PlantLayoutProps {
  readonly auth: Required<NorthmesClientAuth>;
  readonly apiUrl: string;
  readonly fetch: typeof globalThis.fetch;
  readonly modules: readonly ShellModule[];
  /**
   * The client without a plant, which reads the user's companies and plants, and which the
   * company's settings pages read and write through (ADR 0066).
   */
  readonly companiesClient: ApolloClient;
  readonly session: AuthSession;
  readonly onSignOut: () => void;
  /** The user's own choice of the main sidebar, which outlives a visit to a page without a plant. */
  readonly sidebarChoice: SidebarChoice;
}

/**
 * The $plant route's component, the D2 planner shell: the skip link, the sidebar, the top bar with
 * the breadcrumb, the page actions and the Settings button, and main with the route, inside the
 * shell state and Apollo client of the plant. The DOM order is the focus order: skip link, sidebar,
 * top bar, main. A page under /<plant>/settings gets the settings layout inside main, the sidebar
 * collapsed to the rail and the Settings crumb (ADR 0066, #876); a page of the company's settings,
 * such as Users, reads and writes through the client without a plant, with the plant's company in
 * the shell state, so its requests name the company and no plant; Users, for a reader who reads
 * users only at the plant, reads at the plant instead (ADR 0092). Once the user's
 * plants have loaded, a slug that names none of them gets the page of an unknown plant (ADR 0007,
 * D2 ST29) instead of the shell; while they load, or when they fail to, the shell shows the slug.
 */
function PlantLayout({
  auth,
  apiUrl,
  fetch,
  modules: installed,
  companiesClient,
  session,
  onSignOut,
  sidebarChoice,
}: PlantLayoutProps) {
  const { plant } = useParams({ strict: false });
  const main = useFocusPageHeading();
  useEffect(applyStoredTheme, []);
  const {
    data,
    previousData,
    error: companiesError,
    refetch: refetchCompanies,
  } = useQuery(CoreCompanies, {
    client: companiesClient,
    // A retry must reach the server even when the previous directory request stalled.
    context: { queryDeduplication: false },
  });
  // The permissions at the plant and its company, read only when an entry needs one.
  const gated = installed.some(
    (module) =>
      menuLinks(module).some(({ permission }) => permission !== undefined) ||
      (module.settingsLinks ?? []).length > 0 ||
      (module.contributions ?? []).length > 0,
  );
  // A failed refetch may still have a verified editor open. Only a fresh directory
  // can approve a new response, but the prior directory keeps that editor mounted.
  const loaded = data?.coreCompanies ?? previousData?.coreCompanies;
  const companies = loaded ?? [];
  const found = plantOf(companies, plant);
  // A stalled original query can remain in flight after a retry has returned.
  // Wait for the latest retry itself before checking a replacement plant ID.
  const [refreshing, setRefreshing] = useState<Promise<unknown>>();
  const refreshDirectory = useCallback(() => {
    const request = Promise.allSettled([refetchCompanies()]);
    setRefreshing(request);
    void request.then(() => setRefreshing((active) => (active === request ? undefined : active)));
  }, [refetchCompanies]);
  const {
    formats: current,
    failed: formatsFailed,
    refused,
    mismatch,
    missingFromDirectory,
    reconnect: refreshFormats,
  } = usePlantFormats(
    plant,
    found?.plant.id,
    !refreshing && !companiesError && !!data,
    auth,
    apiUrl,
    fetch,
  );
  const locked = mismatch || (!!current && !found);
  const examples = current?.examples === true;
  const modules = useMemo(
    () =>
      examples
        ? installed
        : installed.map((module) => ({
            ...module,
            links: module.links?.filter((item) => !('exampleOnly' in item && item.exampleOnly)),
          })),
    [installed, examples],
  );
  const client = usePlantClient(plant, current?.id, locked, companiesClient, auth, apiUrl, fetch);
  const {
    data: viewer,
    error: viewerError,
    refetch: refetchViewer,
  } = useQuery(CoreViewer, { client, skip: !gated || !current });
  const permissions = useMemo(
    () =>
      locked || viewer === undefined ? undefined : new Set(viewer.coreViewer.plantPermissions),
    [viewer, locked],
  );
  const readPermissions = useMemo(
    () => (viewer === undefined ? undefined : new Set(viewer.coreViewer.companyPermissions)),
    [viewer],
  );
  const companyPermissions = locked ? undefined : readPermissions;
  // A new plant can be missing from the cached directory. Recheck once per visit,
  // and never use the modules response alone to grant access to the page.
  const [checkedMiss, setCheckedMiss] = useState<string>();
  if (checkedMiss !== undefined && (checkedMiss !== plant || found)) setCheckedMiss(undefined);
  useEffect(() => {
    if (current || !missingFromDirectory || loaded === undefined || checkedMiss === plant) return;
    setCheckedMiss(plant);
    if (!refreshing && !companiesError) refreshDirectory();
  }, [
    plant,
    missingFromDirectory,
    loaded,
    checkedMiss,
    current,
    refreshing,
    companiesError,
    refreshDirectory,
  ]);
  // The board subscribes to this callback. Keep its identity stable across retries
  // so a directory response does not restart polling.
  const retryDirectory = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    retryDirectory.current =
      loaded === undefined || mismatch || companiesError || refreshing
        ? refreshDirectory
        : undefined;
  }, [loaded, mismatch, companiesError, refreshing, refreshDirectory]);
  const reconnect = useCallback(() => {
    retryDirectory.current?.();
    refreshFormats();
  }, [refreshFormats]);
  useEffect(() => {
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [reconnect]);
  const mounted = useRef(false);
  useEffect(() => {
    if (current) mounted.current = true;
  }, [current]);
  const shell = useMemo(
    () => ({
      plant,
      home: firstOpenPage(modules, plant, permissions),
      ...(current && { presentation: current.presentation }),
      ...(current?.timeZone && { timeZone: current.timeZone }),
    }),
    [modules, plant, permissions, current],
  );
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // A page is a settings page by its path, whether or not the permissions have loaded, so its
  // layout does not change once they do.
  const inSettings = isSettingsPage(plant, pathname);
  const companyEntry = inSettings ? companySettingsEntryAt(modules, plant, pathname) : undefined;
  const companyPage = companyEntry !== undefined;
  const shown = shownTo(permissions);
  // The contributions the user may see at the plant: the slots render these (ADR 0068).
  const contributions = useMemo(
    () => modules.flatMap((module) => module.contributions ?? []).filter(shownTo(permissions)),
    [modules, permissions],
  );
  const settingsGroups: SettingsGroup[] = settingsGroupsOf(
    modules.map((module) => ({
      moduleId: module.module.id,
      entries: plantSettingsLinks(module)
        .filter(shown)
        .map(({ label, icon, link }) => ({ label, icon, href: link({ plant }).href })),
    })),
  );
  const settingsHome = settingsGroups[0]?.entries[0]?.href;
  const isMobile = useIsMobile();
  const companyId = found?.company.id;
  // The company's settings pages the user may open, which end the plant settings navigation as
  // a group of their own (#876), and which the Settings button leads to for a user without a
  // plant settings page.
  const companyEntries =
    companyId === undefined
      ? []
      : companySettingsEntries(
          modules,
          { company: companyPermissions, plant: permissions },
          plant,
        ).flatMap(({ entries }) => entries);
  const settingsNavGroups: SettingsGroup[] =
    companyEntries.length === 0 || found === undefined
      ? settingsGroups
      : [...settingsGroups, { label: `${found.company.name} settings`, entries: companyEntries }];
  const settingsTarget = settingsHome ?? companyEntries[0]?.href;
  const settingsButton: SettingsButtonTarget | undefined =
    settingsTarget === undefined ? undefined : { href: settingsTarget, current: inSettings };
  // What the settings landing at /<plant>/settings leads to, once the permissions and the user's
  // companies say: the company's pages need both.
  const viewerFailed = viewer === undefined ? viewerError : undefined;
  const companiesFailed = loaded === undefined ? companiesError : undefined;
  const failed = viewerFailed ?? companiesFailed;
  const landing = useMemo<SettingsLandingState>(
    () => ({
      href: settingsTarget,
      loading: failed === undefined && ((gated && viewer === undefined) || loaded === undefined),
      failed,
      retry: () =>
        Promise.allSettled(current ? [refetchViewer(), refetchCompanies()] : [refetchCompanies()]),
    }),
    [settingsTarget, failed, gated, viewer, loaded, current, refetchViewer, refetchCompanies],
  );
  // The shell state of a page of the company's settings: the plant's, with its company.
  // Keep the paused editor on its original company client until verification.
  const [verifiedCompany, setVerifiedCompany] = useState<{ plantId: string; id: string }>();
  if (
    current &&
    !locked &&
    companyId &&
    (verifiedCompany?.plantId !== current.id || verifiedCompany.id !== companyId)
  )
    setVerifiedCompany({ plantId: current.id, id: companyId });
  const editorCompanyId =
    locked && current && verifiedCompany?.plantId === current.id ? verifiedCompany.id : companyId;
  const companyShell = useMemo(
    () => (editorCompanyId === undefined ? undefined : { ...shell, companyId: editorCompanyId }),
    [shell, editorCompanyId],
  );
  const sidebar = useSidebarOpen(inSettings, sidebarChoice);
  const [breadcrumb, setBreadcrumb] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const plantName = found?.plant.name ?? plant;
  // Every page the user can open here, for the All pages index: the sidebar's, then settings.
  const pageGroups: PageGroup[] = [
    ...modules.map((module) => ({
      label: module.label,
      entries: sidebarLinks(module)
        .filter(shown)
        .map(({ label, link }) => ({ label, href: link({ plant }).href })),
    })),
    {
      label: `${plantName} settings`,
      entries: settingsGroups.flatMap(({ entries }) => entries),
    },
    // The company's settings pages, as the plant settings navigation lists them (#876).
    ...(found === undefined
      ? []
      : [{ label: `${found.company.name} settings`, entries: companyEntries }]),
  ].filter(({ entries }) => entries.length > 0);
  const help = <ShellHelpMenu modules={modules} allPagesHref={allPagesHref(plant)} />;
  const live = useRouterState({ select: (state) => state.location.search.source === 'plant' });
  const topBar = useMemo<PageFrameTopBarValue>(
    () => ({
      trail: shellTrail(modules, plant, companies, pathname, inSettings, live),
      titleContext: plantName,
      breadcrumb,
      actions,
    }),
    [modules, plant, companies, pathname, inSettings, live, plantName, breadcrumb, actions],
  );
  // A cached miss is provisional until modules refuses the plant or the fresh
  // directory also omits it. A timeout is a retryable failure.
  const missing = loaded !== undefined && found === undefined;
  if (!current && missing && !refreshing && !companiesError && (refused || checkedMiss === plant)) {
    return (
      <ShellUnknownPlant
        modules={modules}
        companies={companies}
        user={session.user() ?? nobody}
        onSignOut={onSignOut}
        main={main}
        help={<ShellHelpMenu modules={modules} />}
      />
    );
  }
  // A page of the company's settings reads at the company or, for Users and a reader who reads it
  // only at the plant, at the plant, as the permissions say (ADR 0092); it waits for them.
  const readsAt =
    companyEntry === undefined
      ? undefined
      : gated
        ? companyPageReadsAt(companyEntry, readPermissions)
        : 'company';
  // At the company it reads through the client without a plant, with the company in the shell
  // state, once the user's companies say which company the plant is in (ADR 0066). Until then, or
  // until the permissions say where it reads, it shows its loading state under its entry's name, or
  // the failed read with Try again.
  const waiting = companiesFailed ?? (readsAt === undefined ? viewerFailed : undefined);
  const notice = (!current || locked || formatsFailed || companiesError) && (
    <PlantFormatNotice
      failed={formatsFailed || !!companiesError}
      verified={!!current}
      locked={!!current && locked}
      retry={() => {
        // The retry button leaves the page as the new request starts.
        main.current?.focus();
        reconnect();
      }}
    />
  );
  // Gate the outlet itself: plugins need not know about the host's pending context.
  // Keep the outlet in the same position if a refresh fails during an edit.
  const outlet = (
    <>
      {notice}
      {current && (
        <PageMounted.Provider key={current.id} value={mounted}>
          <div
            className="contents"
            inert={locked}
            onSubmitCapture={locked ? blockEdit : undefined}
            onClickCapture={locked ? blockEdit : undefined}
            onKeyDownCapture={locked ? blockEdit : undefined}
          >
            <ExamplePlant.Provider value={examples}>
              <PlantAccessContext.Provider
                value={
                  found
                    ? {
                        company: found.company,
                        plantId: current.id,
                        companyClient: companiesClient,
                        permissions,
                        companyPermissions,
                        error: viewerError,
                        retry: refetchViewer,
                      }
                    : undefined
                }
              >
                <Outlet />
              </PlantAccessContext.Provider>
            </ExamplePlant.Provider>
          </div>
        </PageMounted.Provider>
      )}
    </>
  );
  const settingsPage =
    (missing || formatsFailed) && !current ? (
      outlet
    ) : !current && isSettingsLanding(plant, pathname) ? (
      <ShellSettingsLanding />
    ) : !companyPage || readsAt === 'plant' ? (
      outlet
    ) : locked && (readsAt === undefined || companyShell === undefined) ? (
      notice
    ) : readsAt === undefined || companyShell === undefined ? (
      <PageFrame
        title={entryAt(modules, { plant }, pathname)?.label ?? 'Settings'}
        state={
          waiting === undefined
            ? { status: 'loading' }
            : {
                status: 'error',
                title: 'Could not load settings',
                error: waiting,
                onRetry: () => (companiesFailed ? refetchCompanies() : refetchViewer()),
              }
        }
      >
        {null}
      </PageFrame>
    ) : (
      <ApolloProvider client={companiesClient}>
        <ShellProvider value={companyShell}>{outlet}</ShellProvider>
      </ApolloProvider>
    );
  const page = inSettings ? (
    <ShellSettingsLayout
      column={
        <ShellSettingsNav
          company={found?.company.name ?? ''}
          title={`${plantName} settings`}
          groups={settingsNavGroups}
          pathname={pathname}
        />
      }
    >
      <SettingsLandingProvider value={landing}>{settingsPage}</SettingsLandingProvider>
    </ShellSettingsLayout>
  ) : (
    outlet
  );
  return (
    <ApolloProvider client={client}>
      <ShellProvider value={shell}>
        <SkipLink targetId={inSettings ? settingsContentId : mainId} />
        <SidebarProvider open={sidebar.open} onOpenChange={sidebar.onOpenChange}>
          <ShellSidebar
            id={sidebarId}
            modules={modules}
            plant={plant}
            companies={companies}
            user={session.user() ?? nobody}
            onSignOut={onSignOut}
            permissions={permissions}
            help={isMobile ? help : undefined}
          />
          <SidebarInset className="min-w-0">
            <ShellTopBar
              sidebarId={sidebarId}
              breadcrumbRef={setBreadcrumb}
              actionsRef={setActions}
              settings={settingsButton}
              help={isMobile ? undefined : help}
            />
            <PageFrameTopBar value={topBar}>
              <main
                id={mainId}
                ref={main}
                tabIndex={-1}
                className="flex-1 px-4 py-6 md:px-7 focus-visible:outline-offset-[-4px]"
              >
                <PageGroupsProvider value={pageGroups}>
                  <DataLanguageProvider value={found?.company.dataLanguage ?? undefined}>
                    <ReconnectContext.Provider value={reconnect}>
                      <PlantFormatsPending.Provider value={!current || locked}>
                        <ContributionsProvider value={contributions}>{page}</ContributionsProvider>
                      </PlantFormatsPending.Provider>
                    </ReconnectContext.Provider>
                  </DataLanguageProvider>
                </PageGroupsProvider>
              </main>
            </PageFrameTopBar>
          </SidebarInset>
        </SidebarProvider>
      </ShellProvider>
    </ApolloProvider>
  );
}
