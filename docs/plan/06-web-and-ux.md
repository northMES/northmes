# Web and UX

The NorthMES web app is one browser shell (`apps/web`) that loads one React remote per module at run time through Module Federation. The shell is a pure `@module-federation/runtime` host: it asks the server which remotes the user may load, registers them, validates each against the `defineWebModule` contract and builds one TanStack Router route tree from the routes the remotes return. React, the router, Apollo Client, `@northmes/web-sdk` and `@northmes/ui` are shared singletons that the shell provides and no remote bundles. In-repo remotes ship no CSS; the shell builds one Tailwind stylesheet from their sources. Nest serves the shell and every remote from one origin under a strict content security policy. Screens are built from shared patterns in `@northmes/ui` and `@northmes/web-sdk` (data table, entity list, detail page with a History tab, forms, settings, page states) and from the master-data kit. The whole app targets WCAG 2.2 AA, and the planning board meets 2.5.7 and 2.5.8 with non-drag move paths and cluster targets. Every UI task starts from a design approved in the Claude Design project. This document is the build plan for all of that; the decisions themselves live in the ADRs it links.

## Decisions this document relies on

| ADR | Status | What it fixes for the web app |
|---|---|---|
| [0019 Web shell with React Module Federation remotes](../adr/0019-web-shell-with-react-module-federation-remotes.md) | accepted | Runtime host, remote contract, singletons, CSS rule, plant switch, browser floor |
| [0020 Frontend libraries](../adr/0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md) | accepted | TanStack Router, Apollo Client 4, codegen, the component base (shadcn on Base UI, which [ADR 0094](../adr/0094-ui-sdk-as-the-component-base-of-the-web-app-in-place-of-shadcn-on-base-ui.md) replaces with UI SDK), forms, design tokens |
| [0017 Zod contracts as the single source for inputs](../adr/0017-zod-contracts-as-the-single-source-for-inputs.md) | accepted | One schema per command for the pipeline, GraphQL inputs and forms; fieldErrors |
| [0012 Commands as the single write path](../adr/0012-commands-as-the-single-write-path.md) | accepted | Parse step, DomainError, error extensions |
| [0062 Web form contracts, URL view state and module link manifests](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md) | accepted | The URL search serializer and `defineSearch`, link manifests and moved routes, nav entries from routes, the contracts packages and Zod that remotes bundle, measured inputs, the package homes of these names |
| [0021 Accessibility target WCAG 2.2 AA](../adr/0021-accessibility-target-wcag-2-2-aa.md) | accepted | Target, shell services, gates, board accessibility |
| [0022 Shared building blocks](../adr/0022-shared-building-blocks-packages-the-master-data-kit-settings-and-generators.md) | accepted | Package map, promotion rule, master-data kit, settings |
| [0018 Realtime subscriptions](../adr/0018-realtime-subscriptions-over-graphql-ws-fed-by-the-event-tail.md) | accepted | Per-plant client, reconnect rules, stale tabs after an upgrade |
| [0016 GraphQL list conventions](../adr/0016-graphql-list-conventions-connections-relations-filter-sort-search-and-group-by.md) | accepted | Connections, filter, sort, search and group by that `DataTable` renders |
| [0037 Plugins](../adr/0037-plugins-drop-in-packages-command-validators-and-ui-slots.md) | accepted | UI slots as versioned contracts, slot rendering rules |
| [0043 Health endpoints and System health](../adr/0043-health-endpoints-graceful-shutdown-and-the-system-health-page.md) | accepted | Browser errors reach the server |
| [0035 AI provider port](../adr/0035-ai-provider-port-with-customer-configured-providers.md) | accepted | Chat panel accessibility and disclosure text |
| [0024 Time](../adr/0024-time-utc-instants-plant-wall-clock-temporal-and-the-clamp-resolver.md) | proposed | Time scalars, plant time display, Temporal bootstrap |
| [0061 Presentation settings for dates, clocks and numbers with one pinned locale](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md) | accepted | `core.presentation` with `dateFormat`, `hourCycle` and `numberFormat`, the formatters in `@northmes/contracts`, the pinned base locale, `PresentationProvider`, the Intl lint, presentation kept out of machine-readable output |
| [0023 SI units](../adr/0023-si-units-with-a-northmes-unit-catalog.md) | accepted | Unit-aware number input and unit arguments |
| [0053 Translation](../adr/0053-translation-english-first-general-translation-later.md) | accepted | English first, plain-string labels, `lang` on master data text |
| [0011 Principals, credentials and same-origin rules](../adr/0011-principals-credentials-and-same-origin-rules.md) | proposed | CSRF header, WebSocket close codes |
| [0030 A planning board built in house](../adr/0030-a-planning-board-built-in-house.md) | proposed | Board and job order table view |
| [0033 Online operator station](../adr/0033-online-operator-station-in-the-production-start-module.md) | accepted | Station mount, targets, idle warning |
| [0038 Versions and releases](../adr/0038-versions-and-releases-lockstep-0-x-release-please-api-reports.md) | accepted | Shared version checks, API reports for MIT packages |
| [0049 Delivery workflow](../adr/0049-delivery-workflow-handoff-thin-vertical-slices-and-claude-design-per-task.md) | accepted | Claude Design per task |
| [0079 Design pages as artifacts](../adr/0079-design-pages-as-artifacts-on-the-northmes-design-system-with-the-approved-source-in-the-repository.md) | proposed | Pages as artifacts on the NorthMES design system, approval by artifact version, the approved source in `docs/design/project/` |
| [0044 On-prem deployment with mandatory TLS](../adr/0044-on-prem-deployment-with-docker-compose-and-mandatory-tls.md) | accepted | HTTPS for every browser |
| [0064 REST routes under /api/v1 and OpenAPI from Zod contracts](../adr/0064-rest-routes-under-api-v1-and-openapi-from-zod-contracts.md) | accepted | The shell's endpoints as first-party routes under `/api/v1/web`, Better Auth under `/api/v1/auth`, the reserved plant slugs |
| [0066 Companies created by the CLI, plant slugs unique per installation, company settings at /settings and an onboarding wizard before a plant opens](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md) | proposed | The settings area: every settings page, the company's included, under `/$plant/settings` with `settingsRoutes`, the Settings button and the main sidebar that collapses on a settings page; where `/` sends a user, the onboarding wizard and the gate that keeps a plant closed until its onboarding is complete, `companies`, `admin` and `onboardingState` in `/api/v1/web/modules`, plant slugs unique per installation, `settings` and `admin` as reserved slugs |
| [0067 Plant switcher across companies, nav icons by lucide name and a top bar slot](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md) | proposed | The plant switcher at the top of the sidebar, the company and plant crumbs, `icon` on nav entries and manifests, the collapsed rail, the top bar slot for the later notifications bell |
| [0068 Extension points declared by their owners, contributions as manifest data with code by id, and a plugin inventory](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md) | proposed | Slot kinds and what the host draws for each, contributions as manifest data with implementations by id, `useHost`, the aside id `core/shell/aside/v1`, the banner strip from `BannerSpec` data, the slot table with props and narrow placement, the later slots and their triggers |

A task that implements part of this document moves to Ready only when every ADR it links is accepted with no open confirmation (see [13-delivery-and-github.md](13-delivery-and-github.md)).

## Terms

- Shell: the host app in `apps/web` (AGPL-3.0-or-later). It owns the page frame, a handful of its own routes and the shell services. It holds no module screens.
- Remote: one module's web package, `@northmes/<id>-web`, built with Vite and `@module-federation/vite` and loaded by the shell at run time. It exposes one entry, `./module`.
- Module id: the kebab-case id from the module's `defineModule` manifest (for example `production-start`). The remote's name, its URL segment and its route path derive from it. See [03-modules-and-extensibility.md](03-modules-and-extensibility.md).
- Slot: a typed, versioned place in a screen that its owning module renders and other modules fill (`planning/board/side/v1`). Its owner declares its kind: route, region, tab, field, item, banner or action ([0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)).
- Contribution: one module's entry in a slot. Its id, slot, label, order and permission are data in the manifest's `web.contributes`; the remote supplies the implementation under the same id.
- Closure schema: the GraphQL schema composed from a web package's own module and its `dependsOn` closure. A remote's typed documents are generated against it, so a screen cannot select a field from a module it does not depend on.
- Plant route: the route `/$plant`, where `$plant` is the plant slug, unique per installation. Every planner screen sits under it.
- Settings route: the route `/$plant/settings` under the plant route, where the plant's settings pages and the company's settings pages sit. Each module owns `/$plant/settings/<id>/*` ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).
- Settings navigation: the navigation of one plant's settings, which ends with the company's settings pages as a group, a `nav` landmark inside `main` beside the page content. A page that has one is a settings page ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md#the-settings-area)).
- Onboarding wizard: the steps a new company and each new plant go through before planners use the plant. A plant whose onboarding is complete is open ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).

Domain words (production order, job order, equipment, operation) follow [GLOSSARY.md](../../GLOSSARY.md). The UI label for a job order is "Job".

## Architecture overview

```mermaid
flowchart LR
  subgraph Browser
    Shell["Shell apps/web<br/>module federation runtime host"]
    Core["core remote"]
    Planning["planning remote"]
    Station["production-start remote"]
    Widget["example-widget remote"]
    Shell -->|"loadRemote id/module"| Core
    Shell --> Planning
    Shell --> Station
    Shell --> Widget
  end
  subgraph Host["NorthMES process, role all"]
    Static["static files<br/>/assets and /modules/{id}/{version}/"]
    List["GET /api/v1/web/modules"]
    Errors["POST /api/v1/web/client-errors"]
    Gql["/graphql<br/>embedded gateway: HTTP, graphql-ws, SSE"]
  end
  Caddy["Caddy: TLS, zstd and gzip"]
  Browser -->|"HTTPS, one origin"| Caddy
  Caddy --> Static
  Caddy --> List
  Caddy --> Errors
  Caddy --> Gql
```

The shell, `/graphql`, `/api` and every remote share one origin. There is no CORS, and the session cookie works on every request and on the WebSocket upgrade. Nest serves the files from the `api` role (role `all` on the pilot); there is no `web` role, no server-side rendering and no TanStack Start ([0019](../adr/0019-web-shell-with-react-module-federation-remotes.md), [0002](../adr/0002-modular-monolith-with-module-owned-schemas-and-process-roles.md)). GraphQL and realtime are described in [05-graphql-and-apis.md](05-graphql-and-apis.md); deployment and TLS in [12-operations-and-security.md](12-operations-and-security.md).

## The shell as a pure runtime host

### What the shell is

- A Vite single page app with code-based TanStack Router routes. It runs no federation build plugin. It creates one `@module-federation/runtime` instance, hands its own copies of the shared packages to it with `registerShared`, and loads remotes listed by the server with `registerRemotes` and `loadRemote`.
- Because the shell runs no federation plugin, it scans no package exports. That removes the cause of the earlier white page, where share proxies were built from scanned barrel exports and the shell and remotes ended up with separate React contexts.
- The React Compiler runs through its Babel preset in the shell and in every remote ([0020](../adr/0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md)).
- The shell entry is a two-step bootstrap: it awaits the conditional Temporal polyfill import, then imports the app ([0024](../adr/0024-time-utc-instants-plant-wall-clock-temporal-and-the-clamp-resolver.md)). No other web code imports `temporal-polyfill`.
- The shell creates the router with `parseSearch: urlSearch.parse` and `stringifySearch: urlSearch.stringify` from `@northmes/contracts`. `parse` returns every value as the string in the URL and never parses JSON. `stringify` writes strings as they are, arrays as comma lists (it refuses an item that contains a comma), `true` as `1` and numbers in plain decimal, and drops `undefined`, `null`, empty strings and empty arrays. The `searchKey` helpers decode from that string form and also accept the typed form that `navigate` passes. Link builders in the contracts packages use the same `stringify` ([0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md)).

The federation setup, as tested in the web spike (internal research note 19):

```ts
// apps/web/src/federation.ts (AGPL)
import * as ApolloClient from "@apollo/client";
import * as ApolloReact from "@apollo/client/react";
import { createInstance } from "@module-federation/runtime";
import * as Ui from "@northmes/ui";
import * as WebSdk from "@northmes/web-sdk";
import * as Router from "@tanstack/react-router";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as JsxRuntime from "react/jsx-runtime";

const provided = {
  react: React, "react-dom": ReactDOM, "react/jsx-runtime": JsxRuntime,
  "@tanstack/react-router": Router,
  "@apollo/client": ApolloClient, "@apollo/client/react": ApolloReact,
  "@northmes/web-sdk": WebSdk, "@northmes/ui": Ui,
};

export const mf = createInstance({
  name: "northmes_shell",
  remotes: [],
  plugins: [diagnostics, manifestIntegrity, retryPlugin],
});
mf.registerShared(Object.fromEntries(Object.entries(provided).map(([key, mod]) => [key, {
  version: SHARED_VERSIONS[key], // injected at build time from the installed package.json files
  scope: "default",
  lib: () => mod,
  shareConfig: { singleton: true, requiredVersion: false },
}])));
```

`diagnostics` is a runtime plugin on `errorLoadRemote` that records the lifecycle stage of a failure. `manifestIntegrity` is a runtime plugin on the `fetch` hook that computes the SHA-384 of each `mf-manifest.json` and compares it with the `integrity` value from the module list. `retryPlugin` is `@module-federation/retry-plugin` with its cache-busting query for manifest and entry retries.

### Shell routes and mount points

The shell owns a few code-based routes of its own and three mount points for remotes:

| Route | Owner | Purpose |
|---|---|---|
| Root layout | shell | Landmarks, skip link, top bar, sidebar, live regions outside `#root` |
| Sign-in | shell | Better Auth sign-in for planners and admins |
| `/` | shell | Sends a company admin of one company in onboarding to that company's wizard, and a user with one open plant to that plant; shows a user whose plants are all in onboarding the page "Your company is not open yet", and a user with no plant "No plant is assigned to you yet."; lists every other user's plants grouped by company, with a `<Company> settings` link to the first company page the user may open under the company's first plant, where the user may open one. A company admin of several companies in onboarding stays on this list (proposed). Never picks a default plant ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)) |
| `/$plant` | shell | Plant layout; resolves the slug; an unknown slug is NOT_FOUND, never a default plant ([0007](../adr/0007-tenancy-company-plants-and-the-scope-tree.md)) |
| `/$plant/<id>/...` | remote `<id>` | Each module other than core owns `/$plant/<id>/*` and nothing else. Core is the platform's own module, so its pages sit at the plant root without its id, such as `/plant-a/articles`, and its breadcrumb has no module crumb; `/$plant/onboarding` is the plant wizard ([0074](../adr/0074-core-pages-at-the-plant-root-and-the-company-settings-root.md)). Settings pages sit under `/$plant/settings` instead |
| `/$plant/settings` | shell | The settings landing: goes on to the first settings page the user may open, the page the Settings button opens; it shows its own page only while the permissions and the user's companies load, after a failed read, with Try again, and for a user who may open none |
| `/$plant/settings/<id>/...` | remote `<id>` | Settings pages from `settingsRoutes(settingsRoute)` (name proposed), in the plant's layout with the settings navigation and the main sidebar on the rail. Core's sit at the settings root without its id, `/$plant/settings/<page>` ([0074](../adr/0074-core-pages-at-the-plant-root-and-the-company-settings-root.md)): Plant, Machines, Equipment groups and Calendars of the plant, such as `/plant-a/settings/machines`, and Users, Roles and Warehouses of the company, such as `/plant-a/settings/users`, whose requests carry no `x-northmes-plant` and pass `companyId`, except Users for a user who reads users only at the plant, which reads at the plant ([0092](../adr/0092-one-users-page-for-the-company-and-its-plants-read-at-the-plant-by-a-plant-reader.md)); the planned Plants page (create a plant) is `/$plant/settings/plants`. Planning's are Planning rules at `/plant-a/settings/planning` and Board fields at `/plant-a/settings/planning/board-fields`. |
| `/station/$stationId` | shell layout, production-start remote | Full-screen station layout without sidebar ([09-operator-station.md](09-operator-station.md)) |
| Status route | shell | Minimal status page that still renders when the core remote fails, because System health lives in the core remote |
| "All pages" index | shell | Lists every route title (WCAG 2.4.5), built from the same titles as the route suite |
| `/$plant/<id>/$` placeholder | shell | Added for each module that failed to load |
| Unknown path under `/$plant/<id>/` | shell | Each loaded module's subtree gets a `notFoundComponent` with the title `Page not found · <module label> · Plant A · NorthMES`, one `h1` and a link to the module's first nav entry. An unknown path at the plant root is the plant's own page not found, because the plant root is core's. The router's `defaultNotFoundComponent` covers all other paths |

The plant slug is the first segment of every planner URL, so it cannot be `api`, `graphql`, `mcp`, `health`, `modules`, `assets`, `station`, `settings` or `admin`: the first six are server paths, `station` is the station mount and `settings` is the word of the settings area, so no plant URL reads as one. `admin` was the admin mount, which the settings area replaced, and stays reserved while the #313 variations round's question 3 is open. Core's plant slug schema refuses these slugs ([0064](../adr/0064-rest-routes-under-api-v1-and-openapi-from-zod-contracts.md), [0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).

Remotes return code-based route subtrees from `routes(plantRoute)`, for the station from `stationRoutes(stationRoute)`, and for settings from `settingsRoutes(settingsRoute)` under `/$plant/settings`. Screens inside a module are lazy (`lazyRouteComponent`), and their chunks load from the remote's own path on first navigation. TanStack Router builds its route tree once, when the router is created, so a change in the set of loaded modules means a full page load.

### Onboarding wizard and the plant gate

A new company starts with a company wizard (company name, formats, first plant), whose route is open because a new company has no plant and the company's settings pages sit under a plant, and each new plant with a plant wizard at `/$plant/onboarding` (plant, formats, calendar, ERP connection, machines, planning rules, AI assistant, stations, people, review and open). Modules declare their steps in the manifest's `onboarding` key. Core's wizard frame lists the steps with their state, and a step of another module opens that module's own screen from its link manifest, which links back to the wizard; a company step of another module appears in the first plant's wizard. The state lives on the server, so another browser or admin resumes it ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).

Until "Open plant" completes onboarding, only holders of `core.onboarding:manage` use the plant; they see the banner with the plant's name, for example "Plant D is in onboarding. Until onboarding is complete, only people who manage its onboarding can open it.", with the link "Continue onboarding" to the wizard. Anyone else with a role there sees the page with the plant's name, for example "Plant D is not open yet" ("Its onboarding is not complete. You can open it once an admin completes onboarding."), instead of the plant's screens, and the switcher leaves the plant out. The wizard is a new kind of screen, so it gets a variations round before its spec page. The wizard, its design task, the plant gate and the module steps are built in [E06-S14](14-roadmap.md#e06-s14-core-guide-a-new-company-and-each-new-plant-through-onboarding) after production planning, so that the steps follow what planning needs; until then a new plant is usable as soon as it is created ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).

The wizard follows the accessibility rules of this document: each step is a `screenRoute` with its own title and `h1`, the step list is a list of links in a fixed order whose current step carries `aria-current="step"`, each step's state is text and not only a color or an icon, each step saves through `useCommandForm`, values entered earlier in the flow are shown again instead of asked for again (WCAG 3.3.7), and the review step lists every step's state and the plant's zone and production day start before "Open plant", which cannot be undone (3.3.4).

### Boot sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Shell
  participant N as Nest
  participant R as Remotes
  B->>N: GET / (index.html, no-cache, CSP header)
  B->>B: /assets/browser-check.js (ES2017): CSS.supports and showPopover checks
  B->>S: two-step bootstrap: Temporal polyfill if needed, then app
  S->>S: secure context check (crypto.subtle)
  S->>N: GET /api/v1/web/modules?plant={slug} (no-store)
  N-->>S: modules, plant and presentation values, per-plant permissions, build identity
  S->>R: registerRemotes, loadRemote(id/module) in parallel, timeout
  R-->>S: mf-manifest.json (SHA-384 checked), entry, ./module
  S->>S: validateWebModule, id and version equal the server entry
  S->>S: routes(plantRoute) and settingsRoutes(settingsRoute) per module, placeholder per failure
  S->>S: createRouter once, defaultErrorComponent, render
```

1. `index.html` ships a static `main` with an `h1` "Loading NorthMES" and a status line, so a failed boot still leaves a heading and text. A boot error renders as a heading plus text.
2. `/assets/browser-check.js`, an external ES2017 file, checks `CSS.supports` for `color-mix()` and `@property`, and that `HTMLElement.prototype.showPopover` exists, because UI SDK opens its popups through the Popover API (ADR 0094). On an unsupported browser it shows a plain page naming the browser and the minimum version, and loads no other script.
3. The shell checks for a secure context. Without one, `crypto.subtle` is missing and the manifest hash check cannot run; the shell says plainly that NorthMES needs HTTPS and reports stage `insecure-context` (see [Failure handling](#failure-handling)).
4. On a plant route the shell fetches `/api/v1/web/modules?plant=<slug>`; on `/` it fetches the same endpoint without `plant` ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)). It registers every listed remote.
5. It loads all remotes in parallel. The load timeout is 10 s for the planner layout and 30 s for the station layout, with a loading indicator per remote after 2 s.
6. It validates each module object with `validateWebModule` and checks that its id and version equal the server's entry. The shell does no range check of its own; the server already filtered on the range ([0038](../adr/0038-versions-and-releases-lockstep-0-x-release-please-api-reports.md)).
7. It calls `routes(plantRoute)` for each valid module, and `settingsRoutes(settingsRoute)` for a module that declares it, before it creates the router, so a deep link into settings resolves on the first render. It checks that each returned route's path equals the module id. Each failed module gets a placeholder route and an "(unavailable)" menu entry at its usual position.
8. It creates the router once with `defaultErrorComponent`, then renders.

### Plant switch

The plant is in the URL and in a header on every request; it is never stored on the session, so a planner can keep two plants open in two tabs ([0007](../adr/0007-tenancy-company-plants-and-the-scope-tree.md)). The plant switcher is a menu of links (WCAG 3.2.2) and lives in the shell only. It is the first item of the sidebar in every sidebar state and lists the plants of `companies` from `/api/v1/web/modules`, grouped by company, with group labels only when the plants span more than one company. A plant in onboarding, listed only for holders of `core.onboarding:manage`, carries "Onboarding" in its link text, so its accessible name reads, for example, "Plant D, Onboarding". The shell hides it when the user can open fewer than two plants. A plant of another company follows the same rules as one of the same company ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)). On a plant change the shell fetches `/api/v1/web/modules?plant=<new>`:

- If the set of module ids and versions differs, it does a full navigation with `window.location.assign`.
- Otherwise it swaps the permission set, the presentation context and the per-plant Apollo client. The presentation context is the new plant's `timeZone` and resolved presentation values in `PresentationProvider` ([0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)). The `$plant` route renders the client provider for its plant; the old client is stopped and disposed.

Each plant link keeps the current route and its search when the route's only path param is `$plant`. On a route with entity params, the link goes to the nearest ancestor route without them and drops the search. The full navigation uses the same target when the module set differs.

Nav items and slot contributions filter on the current plant's permissions ([0019](../adr/0019-web-shell-with-react-module-federation-remotes.md)).

### Shell layout

- Top bar: the control that collapses the sidebar, the breadcrumb, a page actions slot that remotes fill through the `TopBarActions` portal from `@northmes/ui`, the live-updates status, the Settings button for a user with at least one settings entry, and one help menu at a fixed place (WCAG 3.2.6). Modules add entries to the help menu through `help` in `defineWebModule`, where they appear grouped by module, and never add their own top-level help. The breadcrumb's first crumb is the plant, a link to `/$plant`; when the user's plants span more than one company, a company crumb without a link comes before it, so the plant stays visible in every sidebar state ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)).
- Top bar slot `core/top-bar/items/v1` (proposed id), of the kind `item`: a module adds one item there, such as the bell of the later notifications module, by supplying an icon name, a badge hook and a content component. The shell draws the control from that data at the end of the top bar, after the help menu: an icon button named "{label}, {badge text}" that opens a popover, without `WidgetFrame`, each contribution inside its own error boundary. Where the sidebar is the navigation sheet, as at 320 px, it draws each item in the sheet's footer after the help menu, as D2 draws the bell, and the item opens its content in a sheet. It renders nothing when no module contributes. Release 1 has no contributor, and the slot is built with the first one ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md), [0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)).
- Banner strip: the shell draws banners from `BannerSpec` data (`id`, `severity`, `text`, an optional `link` from a link builder, `dismiss`) in a strip in the page flow under the top bar, so the strip scrolls with the page and never covers the focused element (2.4.11). It shows at most two banners in severity order (error, warning, info), then "Show n more"; each holds plain text and at most one link, and only a `session` banner has a dismiss button. The strip has no live role: each banner's text, whatever its severity, is announced once through the polite region when it appears or changes, as D2 draws it. The shell's own banners use this data: the restore notice, the AI budget states, a plant in onboarding and degraded health for admins. Module banners arrive later through `core/shell/banners/v1` ([0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)).
- Sidebar: the plant switcher first, then core items, then module items, then plugins in their own section, in the stable order the manifests declare (`order` is required, WCAG 3.2.3). Order never follows usage. Each module is one sidebar group, headed by its manifest `web.label`, at its manifest order. Its items are its nav entries, ordered by `nav.order` and then by declaration order. `nav.parent` nests an entry one level under another entry of the same module. `/api/v1/web/modules` adds `modules[].kind` (`core`, `module` or `plugin`), which puts core first and plugins in their own section. A module that failed to load shows its header with "(unavailable)" and no items. The user menu sits at the foot of the sidebar ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)). The sidebar has no Administration section: an entry whose route sits in the settings area shows in the plant settings navigation instead. Core's Master data keeps Articles, Routings and Customers, and Planning keeps Production orders; the machines, equipment groups and calendars registers live in plant settings. Tools, Warehouses, the import inbox and AI usage stay in the sidebar while the #313 variations round leaves them open ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md#the-settings-area)).
- Collapsed rail: the switcher, then one icon per top-level nav entry in the sidebar's order. Each rail link is named by its label, which a tooltip shows on hover and focus; the icon is decorative. A module that failed to load shows its manifest icon at its usual position, with "(unavailable)" in its accessible name ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)).
- Settings area: a Settings button in the top bar, before the help menu, opens the settings of the plant on screen: the first plant settings entry the user may open, else the first company page. Every settings page sits under `/$plant/settings`, the company's pages included, and renders in the plant's layout with one settings navigation inside `main`, beside the page content, in a fixed order (WCAG 3.2.3); the skip link passes it as well as the main navigation (2.4.1). The settings navigation ends with the group `<Company> settings`, which holds the company's pages the user may open. When a page with a settings navigation opens, the main sidebar collapses on its own to the rail, so the table of a settings page keeps about 920 px at 1280. Proposed with it: leaving settings returns the sidebar to the user's own choice, a user who expands it on a settings page keeps it expanded for that visit, and the collapse is announced to no one and moves no focus. At 320 the main sidebar is the navigation sheet, so nothing changes there ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md#the-settings-area), [shell-313-settings-variations.md](../design/shell/shell-313-settings-variations.md)).
- The shell aside slot `core/shell/aside/v1`, of the kind `region`, where the AI chat panel mounts so it survives route changes. At most one panel docks beside `main`; below about 640 px the chat panel opens as a modal sheet ([0035](../adr/0035-ai-provider-port-with-customer-configured-providers.md), [10-ai-and-agents.md](10-ai-and-agents.md), [0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)).
- One `Toaster`, one dialog stack, and `aria-busy` on `main` while a route loads.

## The remote contract

### `defineWebModule`

Each remote exposes exactly one entry, `./module`, whose default export is the value of `defineWebModule`. The types live in MIT `@northmes/web-sdk`:

```ts
// packages/web-sdk/src/contract.ts (MIT)
export interface WebModule {
  readonly id: string;               // equals the manifest id and the URL segment
  readonly version: string;          // equals the manifest version
  readonly northmesRange: string;    // for example ">=0.4.0-0 <0.5.0-0"
  readonly permissions: readonly string[];
  routes?(parent: PlantRoute): AnyRoute;            // subtree under /$plant/<id>, core's pathless at /$plant (ADR 0074); absent for a contribution-only plugin
  stationRoutes?(parent: StationRoute): AnyRoute;   // production-start only in release 1
  settingsRoutes?(parent: SettingsRoute): AnyRoute; // subtree under /$plant/settings/<id>, core's pathless at /$plant/settings (ADR 0066, ADR 0074)
  readonly contributions?: Readonly<Record<string, ContributionImpl>>;   // keyed by the ids in the manifest's web.contributes
  readonly help?: readonly HelpEntry[];             // { id, label, href }; shown in the help menu, grouped by module
  readonly typePolicies?: TypePolicies;             // merged into each per-plant Apollo client
}

// The manifest entry, static data in web.contributes, which /api/v1/web/modules sends with each module
export interface WebContribution<S extends SlotId = SlotId> {
  readonly id: string;               // "example-widget.large-orders"
  readonly slot: S;                  // "planning/board/side/v1"
  readonly label: string;            // required; names the section or control the shell renders
  readonly order: number;
  readonly permission: string;
}

// The implementation, built with the kind helper that matches the slot's kind (ADR 0068):
// region(slot, Component), tab(slot, lazy(...)), field(slot, { useValues, render, Hover? }),
// item(slot, { icon, useBadge, Content }), banner(slot, { layouts, useBanners })
export type ContributionImpl = RegionImpl | TabImpl | FieldImpl | ItemImpl | BannerImpl;
```

`validateWebModule(value, expectedId, manifestContributions)` returns a list of errors and fails on: a missing default export, an id other than the expected one, non-string `version` or `northmesRange`, `routes` that is not a function, a non-array `permissions`, an implementation without a manifest entry, a manifest entry without an implementation, and an implementation whose kind differs from its slot's kind. A contribution without a label fails the catalog check and `pnpm plugin:check`, because the label is manifest data.

### Rules the shell and CI enforce

| Rule | Enforced by |
|---|---|
| A module owns `/$plant/<id>/*` and `/$plant/settings/<id>/*` and nothing else; core's routes have no path and sit at the plant root and the settings root, and no module takes the id of a top-level segment of core's or the shell's routes, such as `articles` at the plant root, `people`, `users` or `roles` at the settings root, or `all-pages` or `settings` ([0074](../adr/0074-core-pages-at-the-plant-root-and-the-company-settings-root.md)) | Shell boot check: each returned route path equals the id, core's top routes are pathless, and an id that is a top-level segment of core or the shell is refused; the catalog check refuses those ids at boot |
| A nav entry without `parent` has an `icon` from `navIconNames`; a manifest `web` block has an `icon` | Contract types; the catalog check refuses a `web` block without `icon` ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)) |
| Id, version and range in `defineWebModule` equal the backend manifest | Build check in `@northmes/web-build` ([0003](../adr/0003-module-package-shape-and-the-definemodule-manifest.md)) |
| A nav entry exists only on a route with a title | Vitest test per remote |
| Every leaf route has a title | Per-remote Vitest harness that walks `module.routes(plantRoute)` ([0021](../adr/0021-accessibility-target-wcag-2-2-aa.md)) |
| Every link manifest entry equals the `fullPath` of a route in the module's tree, with the same params and search definition | Per-remote Vitest harness |
| A link pattern or search key that the previous release published still exists or is covered by a `moved` entry | `pnpm gen` writes `modules/<id>/web/links.snapshot.json` (patterns, params, search keys, their defaults and the enum values each key accepts), and a CI check compares it with the previous release's snapshot, as for slot ids |
| No app path is written as a string literal in `to=`, `href=`, `navigate({ to })`, `redirect({ to })` or `page.goto()` in `modules/*/web`, `examples/*/web`, `apps/web` and `e2e`; paths come from link builders | A pattern check script next to the styling check, with an allowlist entry that needs a reason |
| Labels are plain strings, never React nodes | Contract types; a later command palette and translation read them |
| A contribution's slot belongs to a module in the contributor's `dependsOn` closure | Boot catalog check and the shell's acceptance check against the module list ([0037](../adr/0037-plugins-drop-in-packages-command-validators-and-ui-slots.md)) |
| Every slot declares a kind, and each contribution's implementation matches its slot's kind and its manifest entry | The remote build check in `@northmes/web-build`, `validateWebModule`, the `SlotProps` map in `@northmes/web-sdk` at compile time, and the slot id snapshot, which records each kind ([0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)) |
| A remote queries only fields of its own module and its `dependsOn` closure | Codegen per web package against its closure schema |
| Changing a slot's props adds `v2` and keeps `v1` for one deprecation window | CI check that fails when a slot id from the previous release's snapshot disappears |

### Routes and typed links

- `screenRoute({ parent, link, title, nav, permission, search, component })` from `@northmes/web-sdk` wraps `createRoute`. `link` is the route's entry in the module's link manifest (see below). A route takes its search definition (see [View state in the URL](#view-state-in-the-url)) from its link manifest entry, or from the `search` option when it has no `link`; passing both is a type error. A route without `link` is a pathless layout route: it takes an `id`, never a `path`, and its `search` serves its children. It stores the title in `staticData` and sets the page `head`, declares the nav entry, checks the permission before load, and sets pending and error components. Route, title and nav entry are one declaration. `nav` takes `{ label, icon, order?, parent?, search?, area? }` or a list of them, stored in `staticData.nav`. `area: "settings"` (name proposed) puts the entry in the plant settings navigation instead of the sidebar, and the shell draws the settings layout around its route ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md#the-settings-area)). `icon` is a lucide-react component name from `navIconNames` in `@northmes/contracts`, required on an entry without `parent`; `NavIcon` in `@northmes/ui` renders it, and the collapsed rail shows it ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)). `parent` is the link manifest entry of the route whose nav entry is the parent (for example `parent: planningLinks.orders`). After `routes(plantRoute)`, the shell walks the returned tree, as it does for titles, and builds the module's nav entries from the routes that carry `nav`. Each entry's `to` is the route's own `fullPath`, its search is the entry's preset search, and its permission is the route's permission. A module's nav entries come only from its routes; `defineWebModule` has no nav list ([0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md)).
- `@northmes/web-sdk/routes` exports `createShellRoutes()` and the types `RootRoute`, `PlantRoute`, `StationRoute` and `SettingsRoute`. The shell calls the function once; modules use only the types.
- Each module has a type-only `register.ts` that declares TanStack Router's `Register` for "the shell skeleton plus my own subtree". Links and `useParams` inside a module are then typed; the spike showed that unknown paths and missing params fail typecheck.
- Each module with screens declares its link manifest once, in its MIT contracts package ([0003](../adr/0003-module-package-shape-and-the-definemodule-manifest.md)), from its first screen ([0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md)). `defineModuleLinks` lives in `@northmes/contracts` and imports no router:

  ```ts
  export const planningLinks = defineModuleLinks("planning", {
    board: { path: "board", search: boardSearch },
    orders: {
      path: "orders",
      search: listSearch(productionOrderList),
      children: { order: { path: "$orderId" } },
    },
  });
  ```

  Paths use the router's `$param` syntax, and each segment is either literal or exactly one `$param`. The manifest nests like the route tree. `screenRoute({ parent, link: planningLinks.orders.order, ... })` takes its path segment and search definition from the entry, so each path is written once. Each entry is a builder: `planningLinks.orders.order({ plant, orderId }, search?)` returns `{ to, params, search, href }`. Parameter names come from the pattern through template-literal types, `plant` is required on every plant route entry, values are `encodeURIComponent`-ed, an empty value throws, and `search` is typed from the entry's definition. Inside the module, `to`, `params` and `search` spread into `Link`, and `register.ts` checks them. Other modules, server code such as MCP tools, and e2e specs use `href`, because no TypeScript program sees every module's routes.

  A module with station routes declares them in a separate section of the options argument, `defineModuleLinks(id, entries, { station: { ... } })`. Those builders take `stationId` instead of `plant` and build `/station/$stationId/...`, and the `fullPath` and snapshot checks cover them. Settings pages use a `settings` section in the same way: `defineModuleLinks(id, entries, { settings })` builds `/$plant/settings/<id>/...` and `defineCoreLinks(entries, { settings })` builds `/$plant/settings/...`, and its builders take `plant` ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).
- `defineModuleLinks(id, entries, { moved: { <old full pattern>: <new full pattern> } })` takes moved patterns in the same options argument, so no entry name is reserved. The remote adds `movedRoutes(parent, planningLinks)` from `@northmes/web-sdk`: routes whose `beforeLoad` throws `redirect({ href, replace: true })`, with params mapped by name and the search kept. The target can be in another module, because it is a full pattern string. A moved entry stays for at least one minor release, so the links of an N-1 plugin keep working.
- A link against the dependency direction is a slot contribution: the dependent module contributes the link or a panel to a slot that the target screen owns, as production-start does in `planning/order/panels/v1`.
- `useBreadcrumbs()` in `@northmes/web-sdk` returns the company crumb (when the user's plants span more than one company) and the plant crumb first, then `{ label, href }` for each route match whose route has a title ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)). `PageFrame` takes `crumbs` and an optional `entityLabel`, which replaces the last crumb and the specific part of the document title ("Order 1001 · Plant A · NorthMES").

### Remotes in release 1

One remote per module that has screens: `core` (master data, settings, System health), `planning` (board, job order table view, orders, proposal review), `production-start` (station routes and a panel in planning's order slot), and one for the `example-widget` plugin, which contributes to `planning/board/side/v1`. The backend validator example plugin has no remote. See [Open points](#open-points) for the UI of the Pyramid connector and the AI provider settings.

Slot ids follow `<module>/<area>/<name>/v<N>`. Slots that the shell renders carry the owner id `core`. The slots and their kinds ([0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)):

| Slot id | Kind | Owner | Props (frozen: ids and declared scalars) | Wide | Narrow (below about 640 px) | When |
|---|---|---|---|---|---|---|
| `core/shell/aside/v1` | region, one docked | shell, under the owner id `core` | `{ plantId }` | docked beside `main` | modal sheet | release 1, the AI chat panel; M-39 decides whether the shell or core's remote supplies it |
| `planning/board/side/v1` | region | planning | `{ plantId, paused }` | docked beside the board | D3 decides | release 1, `example-widget` |
| `planning/board/header/v1` (proposed id) | field | planning | `{ plantId }`; one item, the plant | one line in the header | wraps; the full text stays in the accessible name | release 1, the Pyramid connector ("Pyramid data as of {time}"), if M-31 gives it a remote |
| `planning/board/block-fields/v1` (proposed id) | field | planning | `{ plantId }`; items are the blocks of the board's loaded range | on every block, text and icon with `accessibleText`, see [07-production-planning.md](07-production-planning.md) | fewer fields by priority, all of them in the block detail (D3) | release 1, core and the Pyramid connector (M-31) |
| `planning/order/panels/v1` | region | planning | `{ plantId, productionOrderId }` | a column beside the details | stacked below | release 1, production-start |
| `core/top-bar/items/v1` (proposed id) | item | shell, under the owner id `core` | `{ plantId: string \| null }` | a button after the help menu | a button in the navigation sheet's footer, after the help menu, as D2 draws the bell at 320 px; content in a sheet | later, the bell of the notifications module ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)) |
| `core/shell/banners/v1` | banner | shell, under the owner id `core` | `{ plantId: string \| null, layout }` | the strip under the top bar; two shown, then "Show n more" | the same, text wraps | later, the first module banner |
| `planning/order/tabs/v1` | tab | planning | `{ plantId, productionOrderId }` | a tab after General and History | the tab list scrolls | later |
| `planning/orders/columns/v1` | field | planning | `{ plantId }`; items are the rows of the page | a column, not sortable or filterable | the table container scrolls horizontally | later |
| `planning/order/actions/v1` | action | planning | `{ plantId, productionOrderId, version }` | a page action | the page's overflow menu | later |
| `production-start/station/panels/v1` | region | production-start | `{ plantId, stationId, jobOrderId: string \| null }` | the station layout, 44 px targets | stacked | later |
| `core/dashboard/widgets/v1` | region | core | `{ plant }` | a dashboard widget's frame, sized by the user | the one-column list | release 1, `example-article-count` (M-32) |

Slot prop types stay in `@northmes/web-sdk` in release 1, in one `SlotProps` map that also holds each slot's kind, so a plugin types its contribution without importing AGPL code and a wrong slot id or kind fails to compile. A contribution reaches the slot's props and the host's services through `useHost(slot)`; release 1 builds it with `props` only, and each other member (`plant`, `layout`, `size`, `time`, `can`, `live`, `announce`) arrives with its first reader ([0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)). A field's `render` runs once per item and cannot call a hook, so the owner calls `usePlantTime()` once and passes the result as `render(value, { time })`. That argument follows the same rule: it arrives with its first reader, the Pyramid connector's header line ("Pyramid data as of {time}"), if M-31 gives the connector a remote, and until then `render` takes the value only.

## Shared singletons

| Share key | Why one instance |
|---|---|
| `react`, `react-dom`, `react/jsx-runtime` (`react/jsx-dev-runtime` in dev) | Hooks and the renderer |
| `@tanstack/react-router` | Route objects a remote creates must belong to the shell's router |
| `@apollo/client`, `@apollo/client/react` | One normalized cache; `ApolloProvider` context lives in the `react` subpath |
| `@northmes/web-sdk` | Shell context (plant, user, permissions), client factory, slots, `announce()` |
| `@northmes/ui` | Contexts for top bar portal, toasts, dialogs and tooltips; components that match the shell stylesheet |

Rules:

- Every remote declares every share as `{ singleton: true, import: false, requiredVersion: false }`. A remote never bundles a fallback and fails loudly when the shell does not provide a share.
- One list, `packages/web-build/shared.mjs`, feeds the shell and every remote config. A unit test asserts that the shell's `registerShared` keys equal that list.
- Every subpath is a separate share key. A remote that imports an unshared subpath silently gets a private copy (the spike reproduced this with `@apollo/client/cache`). Shared web packages are single-entry, export every name explicitly (Biome `noReExportAll` as an error) and add no new share keys ([0022](../adr/0022-shared-building-blocks-packages-the-master-data-kit-settings-and-generators.md)).
- The `northmes:no-bundled-singletons` guard in `@northmes/web-build` fails a remote build when any chunk contains a module from a singleton package, from `packages/web-sdk/src`, from `graphql`, or from a package on the forbidden-bundle list. That list derives from `@northmes/ui`'s own dependencies (sonner, the primitive library, floating-ui, react-hook-form and the rest), so a remote reaches those only through `@northmes/ui` exports. The derived list leaves out the packages every remote bundles on purpose: `zod`, `@northmes/contracts` and the `@northmes/<id>-contracts` packages. Each remote bundles its own Zod copy. A schema reaches `@northmes/ui` only as a value: the form engine uses the Standard Schema interface, and `SettingsForm` and `EntityForm` read labels through schema metadata, which Zod 4 keeps in a registry on `globalThis`. Shared code never uses `instanceof` on Zod classes ([0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md)).
- `@module-federation/vite` is pinned exactly; every shared and federation package is in the strict pnpm catalog with `overrides` that point the singletons at the catalog. Renovate's `minimumReleaseAge` is strict for the Module Federation packages, and upgrades run on a branch with the contract suite ([0050](../adr/0050-github-organization-rulesets-ci-runners-and-supply-chain.md)).
- `/api/v1/web/modules` checks each remote's shared versions: react the same major and not newer, router and Apollo the same minor, `@northmes/web-sdk` and `@northmes/ui` the same 0.minor. A committed N-1 build of the widget plugin loads in Playwright on pull requests that touch the singleton list or the federation packages ([0038](../adr/0038-versions-and-releases-lockstep-0-x-release-please-api-reports.md)).
- Remotes set `dts: false` and do not use `@module-federation/bridge-react`; remote components render inside the shell's own React tree.

Kept for after the pilot: the experimental external runtime, the DTS plugin, import-map integrity for every chunk, a service worker, enabling plugins without a page reload, and the Rsbuild build path. The Rsbuild path is the tested exit if the Vite plugin fails: the shell reads only `mf-manifest.json`, so a remote can switch bundler without a shell change.

## CSS rules

The spike reproduced the reason for these rules: a remote's own unprefixed Tailwind sheet loaded after the shell's sheet redeclared `.hidden` in the same layer and broke the shell's `md:flex`. Each later remote could break every earlier one.

- In-repo remotes (`modules/*/web`) import no stylesheet and emit no CSS. A build check fails when one emits CSS bytes; an empty import still produces a 0-byte file, so the rule is "import no stylesheet".
- The shell builds one Tailwind sheet. `pnpm gen` writes `apps/web/src/styles/sources.gen.css` with one explicit `@source` directory per remote's workspace dependency closure plus `packages/web-sdk/src`. It never scans built `dist` JS. Wildcard directory segments are not used, because Tailwind matched nothing for `modules/*/web/src` in the spike.
- Dynamic class names are banned by a review rule. Palette classes go through `@source inline()`. Board block colors are a CSS variable, not a class per color.
- Anything built through the plugin path (the examples and customer plugins) ships a sheet with a plugin prefix and no preflight, with tokens mapped from the shell's CSS variables. A check requires every utility selector in a plugin sheet to carry its prefix.
- `@northmes/ui` publishes `theme.css` (MIT): the `@theme inline` mapping from Tailwind's theme names (colors, radius, fonts, the board and status tokens) to the shell's CSS variables, plus the dark variant. It holds no token values and no preflight. The shell's sheet imports the same file, so in-repo modules and plugins use the same class names, and a plugin's classes differ only by its prefix (`acme:bg-primary`).
- `pluginStyles({ prefix })` in `@northmes/web-build` writes the plugin's stylesheet entry and wires it into the build:

  ```css
  @layer theme, base, components, utilities;
  @import "tailwindcss/theme.css" layer(theme) prefix(acme);
  @import "tailwindcss/utilities.css" layer(utilities) prefix(acme);
  @import "@northmes/ui/theme.css";
  ```

  Token values stay in the shell, so a token change reaches every plugin without a rebuild. A plugin never copies token values, and NorthMES ships no Tailwind JS config, because Tailwind 4 is configured in CSS.
- The docs site generates a tokens and utilities page from `theme.css` and the token files, and the plugin guide shows the stylesheet entry above.
- Design tokens are CSS variables in `@northmes/ui`. Module styling uses tokens and components; a pattern check rejects raw color classes and status palette utilities in module web sources.
- `forced-color-adjust: none` appears only in the color swatch components; a CI grep fails on any other use.

CSS and the content security policy:

- `style-src 'self'` blocks runtime style injection. sonner gets a pnpm patch that removes its runtime style insertion, and its CSS joins the `@northmes/ui` sheet; a unit test fails if the installed sonner contains `__insertCSS(`.
- UI SDK adds its base CSS when a component mounts. `apps/web/index.html` carries an empty `csp-nonce` meta tag, so UI SDK adds that CSS as a constructed style sheet, which `style-src 'self'` does not govern. A UI SDK release that appends a `<style>` element instead is not taken (ADR 0094).
- A Playwright CSP fixture records `securitypolicyviolation` events, shows a toast and opens each overlay, and fails on any violation.

## Serving and the module list endpoint

### Files and cache headers

| Path | Cache-Control | Notes |
|---|---|---|
| `/` and the SPA fallback (`index.html`) | `no-cache` | Carries the CSP header |
| `/assets/**` (shell build) | `public, max-age=31536000, immutable` | Content-hashed |
| `/modules/<id>/<version>/mf-manifest.json`, `mf-stats.json`, `remoteEntry.js` | `no-cache` with ETag | Fixed names |
| `/modules/<id>/<version>/**` (other files) | `public, max-age=31536000, immutable` | Content-hashed |

Nest mounts each installed module version with `useStaticAssets` and `fallthrough: false`, so a missing file under a module path is a 404, never the shell's HTML. The SPA fallback route refuses `/modules/` and `/assets/` paths. In the image, files live under `web/shell/` and `web/modules/<id>/<version>/`. Caddy encodes zstd and gzip.

The content security policy for the shell:

```text
default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self';
img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'
```

The runtime loads ES module entries with plain `import()` and needs neither inline scripts nor `new Function`. CSP violation reports go to `/api/v1/web/client-errors`.

### `GET /api/v1/web/modules`

The shell takes remote URLs only from this endpoint, never from query parameters or storage. The response is sent with `Cache-Control: no-store`. It lists only modules that are installed, enabled, compatible with the running NorthMES version and permitted for the user at that plant. Called by a user session without `plant`, it returns `plant: null`, `companies`, `admin` and the permissions the user holds at each company node, keyed by company id, and lists the modules with company settings routes (core alone in release 1) when `admin` is true. Called with a plant in onboarding by a user without `core.onboarding:manage`, it returns the `plant` object with `onboardingState` and no modules ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)). This endpoint and `POST /api/v1/web/client-errors` are first-party routes: only the shell, the remotes and the stations from the same image call them, they carry no compatibility promise, and the OpenAPI document leaves them out ([0064](../adr/0064-rest-routes-under-api-v1-and-openapi-from-zod-contracts.md), [05-graphql-and-apis.md](05-graphql-and-apis.md#route-families-and-reserved-path-segments)).

| Field | Meaning |
|---|---|
| `modules[].id`, `version` | Module id and version; the shell checks the loaded module against them |
| `modules[].remoteName` | Federation name derived from the id by the same function the remote config uses; it contains no hyphen |
| `modules[].manifestUrl` | `/modules/<id>/<version>/mf-manifest.json` |
| `modules[].integrity` | `sha384-...` of the manifest, or `null` when the server marked the module degraded |
| `modules[].label`, `order` | From the backend manifest, so a failed module keeps its menu entry and position |
| `modules[].icon` | From the manifest's required `web.icon`; the collapsed rail shows it for a module that failed to load ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)) |
| `modules[].kind` | `core`, `module` or `plugin`; the sidebar puts core first and plugins in their own section |
| `modules[].contributions` | The module's `web.contributes` entries with id, slot, label, order and permission, so the shell names and places a contribution whose remote failed ([0068](../adr/0068-extension-points-declared-by-their-owners-contributions-as-manifest-data-with-code-by-id-and-a-plugin-inventory.md)) |
| `plant` | `{ id, slug, name, timeZone, presentation }`, where `presentation` holds the resolved `dateFormat`, `hourCycle` and `numberFormat`; the shell fills `PresentationProvider` from it ([0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)). `plant.onboardingState` is `inProgress` or `open`. `null` without `plant`, and the shell then uses `DEFAULT_PRESENTATION` |
| `companies` | `[{ id, name, onboardingState, plants: [{ id, slug, name, onboardingState }] }]`: every plant the user can open, grouped by company and sorted by name; a plant in onboarding only for holders of `core.onboarding:manage` there; a company where the user holds a company role but which has no plant yet has an empty list. Empty for a station principal ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)) |
| `admin` | `true` when company settings hold a page for the user: an admin permission at a company node, in release 1 `core.company:update`, `core.plant:create` or `core.onboarding:manage` |
| Per-plant permissions | The permission set of the user at this plant, used by nav items, contributions and `can()` in the shell. Without `plant`: the permissions the user holds at each company node, keyed by company id, so a company settings page offers an action only in the companies where it is allowed |
| Build identity | Version and supergraph hash, compared on reconnect to detect an upgrade |

The `id`, `version`, `remoteName`, `manifestUrl` and `integrity` shape ran in the spike. The other fields come from later decisions; the task that builds the endpoint fixes their names.

At boot the server reads every installed `mf-manifest.json` and checks that each file it lists exists. A missing file marks the module degraded with `integrity: null`, logs `web.asset_missing`, and shows on System health ("planning: 1 missing file").

### Browser errors reach the server

`POST /api/v1/web/client-errors` is authenticated, same-origin, rate-limited and capped at an 8 kB body. It takes `{ moduleId, moduleVersion, stage, code, messageTemplate, route, fingerprint }`, where `stage` is one of `manifest`, `entry`, `validate`, `render`, `slot`, `chunk`, `csp` or `insecure-context`. Rows land in a core table on the audit no-trigger list, grouped by fingerprint with counts, and System health shows them ([0043](../adr/0043-health-endpoints-graceful-shutdown-and-the-system-health-page.md)). Reporters:

- `createRoot` with `onCaughtError` and `onUncaughtError`.
- Window `error` and `unhandledrejection` handlers. `moduleId` comes from the catching boundary or from a stack URL under `/modules/<id>/<version>/`.
- The federation diagnostics plugin, the route error component and each slot boundary.

Nothing leaves the installation. Error telemetry to the project is opt-in and built later ([0052](../adr/0052-error-telemetry-opt-in-and-deferred.md)).

## Data access from screens

### Apollo Client per plant

`createNorthmesClient({ plantId })` in `@northmes/web-sdk` returns one Apollo Client 4 per plant ([0018](../adr/0018-realtime-subscriptions-over-graphql-ws-fed-by-the-event-tail.md)):

- An HTTP link with the plant constant in `x-northmes-plant`, the CSRF header `x-northmes-csrf` ([0011](../adr/0011-principals-credentials-and-same-origin-rules.md)), the client build header `x-northmes-client-build`, and a client time header the server uses to measure clock skew.
- Its own graphql-ws client. Subscriptions take their plant from a `plantId` argument; nothing goes in `connectionParams`. SSE on the same endpoint is the transport for a site that blocks WebSockets, through a fetch-based client that can send the CSRF header.
- The error link, the merged `typePolicies` of the loaded remotes, and data masking on.

The normalized cache is the only GraphQL cache; there is no TanStack Query. Instants stay ISO strings in the cache. A paged table needs no field policy, because every argument is part of the store key. An infinite list uses `relayStylePagination(["filter", "orderBy", "search"])`. After a mutation or an event that touches a listed id, a screen refetches its active list query.

Route loaders preload with Apollo's `createQueryPreloader`. Operations live in `.graphql` files next to the screen. GraphQL Code Generator with `typescript-operations` and `typed-document-node` writes one typed-document file per web package from its closure schema, with const enums. Codegen maps `Instant`, `LocalDate`, `LocalTime` and `LocalDateTime` to the branded types exported by `@northmes/contracts`. The contracts' time value schemas output the same brands, so `z.output` of a contract input is assignable to the generated mutation input type without a cast. A type test per command asserts this. There are no generated hooks; screens call Apollo's hooks with typed documents and read fragments with `useFragment`. `@unmask` is allowed where the board needs raw speed.

### Live data, reconnects and upgrades

```mermaid
stateDiagram-v2
  [*] --> Connected
  Connected --> Reconnecting: socket closed or pong timeout
  Reconnecting --> Connected: connected again, refetch active queries
  Reconnecting --> SignIn: close 4401
  Reconnecting --> NoAccess: close 4403
  Connected --> Outdated: build or supergraph hash differs
  Reconnecting --> Outdated: module list integrity differs
  Outdated --> [*]: user reloads
```

- graphql-ws settings: `retryAttempts: Infinity`, `retryWait` capped at 10 s with jitter, `shouldRetry` false for close codes 4400, 4401 and 4403, `keepAlive: 10000`, and a pong timeout that closes with 4499 after 5 s. The library defaults gave up after about 31 to 46 s, which every upgrade exceeds.
- After a reconnect the client refetches every active query and compares the `/api/v1/web/modules` versions and integrity with its boot values.
- While reconnecting, the top bar shows "Live updates paused, reconnecting" through the polite live region. The board's Pause control shares that state, and board moves are disabled while the socket is disconnected ([0029](../adr/0029-per-planner-drafts-soft-locks-and-the-plan-revision.md)).
- Close code 4401 sends the user to sign-in. Close code 4403 shows an access message.
- The gateway returns `x-northmes-build: <version>+<supergraphHash>` on every response and in the graphql-ws `connection_ack` payload, and rejects a mutation whose `x-northmes-client-build` differs with `core.client_outdated`. Queries pass.
- A blocking reload dialog opens on a build mismatch, on `GRAPHQL_VALIDATION_FAILED`, on a failed dynamic import, and on a changed supergraph hash or manifest integrity in `/api/v1/web/modules`. While it is open, the link refuses mutations on the client. Stations reload by themselves only when no form holds unsent input.

## Failure handling

| Failure | What the user sees | Reported as | Test |
|---|---|---|---|
| Unsupported browser | Plain page naming the browser and the minimum version | none | `browser-check.js` with `CSS.supports` mocked false, or with no `HTMLElement.prototype.showPopover`, renders the message and loads no other script |
| Plain HTTP | Message that NorthMES needs HTTPS | stage `insecure-context` | Playwright on an HTTP origin |
| Remote files missing, manifest 404, hash mismatch | "(unavailable)" menu entry at its usual position, placeholder route with title "Production start unavailable · Plant A · NorthMES" and one focused `h1` showing stage and code | stage `manifest`; server log `web.asset_missing` | Degraded-path specs: one module's files missing, one wrong manifest hash; sidebar order equals a run with all remotes present |
| Slow remote | Per-remote loading indicator after 2 s; retry with a new request; placeholder only after the timeout (10 s planner, 30 s station) | stage `manifest` or `entry` on final failure | production-start delayed 12 s: no placeholder at 10 s on the station mount |
| `./module` throws or fails validation | Placeholder for that module, the rest works | stage `entry` or `validate` | Module throwing at evaluation produces a client error row within 2 s |
| Remote screen throws | `defaultErrorComponent` with a title and `h1`; header and menu stay | stage `render` | Playwright |
| Lazy chunk missing (tab older than the installed version) | Reload dialog | stage `chunk` | `stale-tab.spec.ts` |
| Core remote broken | Shell status route still renders | stage `entry` | Core remote deleted |
| Slot contribution throws | Fallback inside that contribution's frame, with a role and accessible name; focus moves to it when focus was inside the widget; selecting another entity resets it | stage `slot` | Fixture widget that throws for one order and rejects a promise for another |
| A `field` contribution's `useValues` or `render` throws | The owner draws its items without that field; the error is reported once, not once per item | stage `slot` | A board whose block-field contribution throws in `useValues` draws every block without that field and reports one error |
| A contribution's remote fails to load | Each of its contributions shows the fallback named by its manifest label | stage `manifest` or `entry` | A contribution whose remote failed shows a fallback named by its manifest label |
| Socket lost | "Live updates paused, reconnecting"; moves disabled | none | `reconnect-after-outage.spec.ts` |
| Server restarting (502 or 503 from `/graphql` or `/api`) | The top bar shows that the server is restarting through the polite live region, moves and mutations stay disabled, and the shell retries; a full page load gets Caddy's maintenance page. Final English copy comes from design task D2 | none | Nightly Compose: stop `app` with the board open; the shell shows the restarting state, not the route error component, and recovers without a reload after `app` starts |
| Server upgraded while the tab is open | Reload dialog; mutations refused | `core.client_outdated` from the gateway | `stale-tab.spec.ts` |

Each slot contribution renders in its own error boundary, keyed by contribution id with reset keys from the slot's selected entity.

## Dev workflow

- `pnpm dev` runs the one stack script that also serves e2e setup and the handoff demo ([0058](../adr/0058-developer-environment-source-exports-one-stack-script-and-one-gate-command.md)). It starts Postgres from the pinned image through Testcontainers, migrates, seeds a company, a plant, a planner and an operator, and starts Nest (rebuilt by `tsc -b --watch`, restarted after each completed build), the shell's Vite dev server and one Vite dev server per remote.
- Ports come from binding `127.0.0.1:0` and reach the shell proxy and the remotes through environment variables. pnpm dev hands the shell's dev server the routes in `NORTHMES_DEV_PROXY`: `/modules/<id>/` to each remote's dev server, and `/api`, `/graphql`, `/health` and `/modules` to Nest, WebSockets included, so the page keeps one origin. Nest has no dev mode, and the remotes set no `cors` or `server.origin`.
- Workspace packages export their TypeScript sources through the `@northmes/source` condition, so a fresh worktree needs no build step.
- A remote edit reaches the page through React Fast Refresh across the federation boundary and keeps component state (63 to 230 ms in the spike). An edit to the shell's `main.tsx` reloads the page.
- The `northmes:restart-on-shared-export-change` plugin restarts a remote's dev server when a shared package's entry file changes; the page needs one reload. The shell never restarts.
- A new Tailwind class in a remote file appears without a reload, because the shell's sheet scans the module's source directory.
- `pnpm gen` writes, in a fixed order, the schema snapshots, the closure schema per web package, the typed documents, `sources.gen.css` and the link snapshots (`modules/<id>/web/links.snapshot.json`) (database types and reference docs follow). `pnpm gen --check` fails on drift.

If the number of Vite watchers becomes a problem, a `pnpm dev --web <id>` option that runs only named remotes as dev servers and serves the rest from their last build is the planned fallback; it is not built in release 1.

## Shared web packages

All three are MIT, import nothing AGPL, and carry an API Extractor report from the first commit (`@internal` by default, `@beta` for what the example plugins use). Each has a section in the root `AGENTS.md` that states what it owns, what it refuses and its test floor ([0022](../adr/0022-shared-building-blocks-packages-the-master-data-kit-settings-and-generators.md)). The view state, link and form names in the table follow [0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md), and the presentation names follow [0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md); the formatters themselves are pure functions in `@northmes/contracts` (see [Time, numbers and units](#time-numbers-and-units)).

| Package | Owns | Refuses | Shared at run time |
|---|---|---|---|
| `@northmes/web-sdk` | `defineWebModule`, `validateWebModule`, contract and slot prop types, the slot kind helpers and `useHost`, `createShellRoutes` and route types, `screenRoute`, `movedRoutes`, `ShellProvider` (rendered only by the shell; it fills `PresentationProvider` from `/api/v1/web/modules`) and `useShell`, `createNorthmesClient`, `useConnection`, `useListState`, `useViewState`, `useBreadcrumbs`, `ModuleLink`, `useCommandForm`, `usePermission` and `<Can>`, `announce()`, `<Slot>` and the slot registry, `usePlantTime()` (formatters bound to the plant's zone and presentation values), `masterDataRoutes` and `MasterDataLookup` | Module domain logic | singleton |
| `@northmes/ui` | the NorthMES primitives on UI SDK and the components built on them, tokens and the two-tone focus ring, presentational patterns (see [UI patterns](#ui-patterns)), `NavIcon`, `LinkProvider`, `PresentationProvider` and `usePresentation()` (which returns `DEFAULT_PRESENTATION` outside a provider), the form engine `useZodForm` and, exported by name, the react-hook-form pieces module forms need: `useFieldArray`, `useWatch`, `useController`, `useFormContext`, `FormProvider` and the types `FieldPath`, `FieldValues`, `UseFormReturn` and `SubmitHandler`; block and swatch text color through `textColorFor` from `@northmes/contracts` | Apollo, TanStack Router and GraphQL imports, so later MCP Apps views can use it | singleton |
| `@northmes/web-build` | `defineRemoteConfig({ id, version })`, the shared list `shared.mjs`, the browser floor and explicit `build.target`, the `no-bundled-singletons`, no-CSS and restart guards, the `sources.gen.css` generator, plugin build helpers | Run-time code | build time only |

`defineRemoteConfig` names the `./module` expose once and writes it into both the federation config and Rolldown's `input`, so a remote's `vite.config.ts` is two lines. It declares `@module-federation/vite`, `@vitejs/plugin-react` and `@tailwindcss/vite` as dependencies, so it also works outside the workspace.

Import rules for module and plugin web code (Biome `noRestrictedImports`): no direct import of `@ui-sdk/*`, `@base-ui/*` or Radix ([0020](../adr/0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md), ADR 0094). Forms, tables, toasts and virtualization come through `@northmes/ui` exports. A change to a shared web package is its own task and pull request, ordered before the module tasks that use it.

A composite with a judgement (`DataTable`, `EntityForm`) is promoted to a shared package at the third use, or at the second when both users ship in release 1. The second copy carries `// shared-candidate: #<issue>`, and a copy detector over `modules/*` fails on a third copy unless it is promoted or allowlisted.

## UI patterns

### Patterns in `@northmes/ui`

| Pattern | Release 1 users | Contract |
|---|---|---|
| `PageFrame` | Every screen | Renders the `h1` (`tabindex="-1"`) from the route title outside every data Suspense, a breadcrumb, and actions into the top bar slot |
| `Card` | Every screen | The panel surface; no hand-written panel class strings |
| `DataTable` | Production orders, job order table view, registers, audit admin list, connector import log | Server paging, sort on declared columns, toolbar, row link, states |
| `EntityListPage` | Registers, production orders | `PageFrame` plus `DataTable` plus the four list states |
| `EntityDetailPage` | Production order, registers | Tabs: General, History, slot tabs |
| `HistoryTab` | Production order, registers | Field diffs from the audit trail with labels from the definition |
| `EntityForm`, `useZodForm` | Register forms, settings, connector and AI provider forms | react-hook-form 7 with the Standard Schema resolver |
| `SettingsForm` | Core, planning, connector, AI provider settings | Renders a `defineSettings` schema |
| `StatusBadge` | Order status, archived, connector health | Icon plus text, never color alone |
| `EmptyState`, `LoadingState`, `ErrorState` | Every list and detail | See [Page states](#page-states) |
| `ConfirmDialog` | Archive, break lock, release | Optional or required reason field, focus restore, correct button roles |
| `DateTimeText` | Board detail, lists, history, station | Reads `PresentationProvider`; zone label when the browser zone differs from the plant zone |
| `MeasureText` | Lists, detail pages, history | Measured value with the catalog symbol and display decimals; the accessible name uses the unit's full name |
| `QuantityInput` | Station report, order quantity | Decimal value parsed with the plant's number format; unit restricted to one dimension |
| `ColorSwatchPicker` | Equipment group, equipment | 20-color palette plus any color; text by `textColorFor` |
| `Lookup` | Register references, cross-module pickers | Typeahead plus browse dialog |
| `DefinitionList`, `IdentifierLink` | Detail screens, tables | |
| `HoverCard` | Board block hover, tooltips with content | Opens on hover and on focus; see [Accessibility](#accessibility-wcag-22-aa) |

Primitives follow the accessibility rules below: `Button`, `IconButton` (a required `label` prop, 36 px default), `Field` (label, description and error wired; the description accepts children), `Input`, `NumberField`, `Select`, `Combobox`, `Checkbox` with a 24 px hit area, `Dialog`, `Sheet`, `Menu`, `Tabs`, `Table`, `Tooltip`, `VisuallyHidden`, `SkipLink`, `Toaster`. No component accepts a prop it silently ignores, and coverage includes all of `packages/ui/src`. Not in `@northmes/ui` in release 1: the plant switcher (shell only), timeline primitives (the board only), charts and comments.

Components in `@northmes/ui` that navigate (the `DataTable` row link, `IdentifierLink`, `EmptyState` actions and the `PageFrame` breadcrumb) take an `href` and render it through the link component from `LinkProvider` in `@northmes/ui`. Without a provider, the component is a plain `<a>`, so `@northmes/ui` tests and later MCP Apps views need no router. `@northmes/web-sdk` exports `ModuleLink`, which renders `<a href>`, preloads on intent and, on an unmodified primary click, calls `router.navigate({ href })`. The shell mounts `<LinkProvider component={ModuleLink}>` once, inside `RouterProvider`. Module code renders a cross-module link as `<ModuleLink href={planningLinks.orders.order({ plant, orderId }).href}>`.

### View state in the URL

State a coworker needs to see the same view lives in the URL: the open tab, filters, sort, grouping, search, page, board zoom and visible range, and the selected entity whose panel is open. State that only this person needs stays in component state: an open dialog or menu, hover, focus, collapsed groups and paused live updates.

- `defineSearch({ <key>: searchKey.<kind>(...) })` in `@northmes/contracts` declares a route's keys as Zod 4 schemas with defaults. Each key falls back to its default on its own, so one bad key never resets the others or renders the error component ([0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md)).
- `screenRoute` sets `validateSearch` from the route's search definition: the `search` of its link manifest entry, or the `search` option on a route without a `link`. Passing both is a type error. It adds `stripSearchParams(defaults)` so defaults never appear in the URL, and sets `loaderDeps` to the keys marked data, so a tab or panel change does not rerun the loader. These options sit on the route object that `routes(plantRoute)` returns, never in a lazy file.
- `useViewState(Route)` in `@northmes/web-sdk` returns the typed values and `setView`. `setView(patch, { push? })` merges into the current search, removes a key set to `undefined` and keeps the scroll position. It replaces the history entry unless `push` is true. Opening a detail panel or switching a tab passes `push: true`, so Back undoes it.
- `listSearch(listDefinition)` in `@northmes/contracts` is `defineSearch` plus the list keys, and `useListState` reads the state of a route that uses it (see [Lists](#lists)).
- `EntityDetailPage` keeps the open tab in the `tab` key: `general` is the default, `history` is the History tab, and a slot tab uses its contribution id. An unknown id falls back to `general`.
- When a key in the URL fails its schema, the route drops it with a replace navigation, and `PageFrame` shows a polite status: "This link had 1 setting that no longer applies, so it was ignored." Changing a default, removing a search key or removing an enum value a key accepts is a URL contract change, and the link snapshot (`modules/<id>/web/links.snapshot.json`, see [Rules the shell and CI enforce](#rules-the-shell-and-ci-enforce)) records it.

### Lists

A list is a Relay connection on the server ([0016](../adr/0016-graphql-list-conventions-connections-relations-filter-sort-search-and-group-by.md), [05-graphql-and-apis.md](05-graphql-and-apis.md)). On the web:

- `useListState(listDefinition)` reads the state of a route whose search is `listSearch(listDefinition)`: `defineSearch` plus the list keys, built from the list declaration in the module's contracts package (see [View state in the URL](#view-state-in-the-url)). It returns valid values with defaults, the GraphQL variables, `setFilter`, `setSort`, `setGroup`, `next`, `previous` and `clear`. Any change to filter, sort, search or size drops the cursor. URL parameters: `q` (search), one key per filter field, `sort=deadlineAt,-priority`, `group=status`, `size=50`, `page`, `after` or `before` (the opaque cursor) and `archived=1`. A filter's URL key is its GraphQL filter field name (`status=planned,active`, `deadlineAtDate=2026-10-01..2026-10-31`, `customerId=<id>`). Reserved keys: `q`, `sort`, `group`, `size`, `page`, `after`, `before`, `archived`, `view` and `tab`. `defineList` throws at definition time when a filterable field's key equals a reserved key. `page` is the 1-based page counter behind "Rows 51 to 100 of 500"; it travels with the cursor and is dropped with it.
- `useConnection(document, variables)` runs the query with `errorPolicy: "all"`, turns relation-path `NOT_FOUND` and `FORBIDDEN` errors into cell states, and returns rows, `pageInfo`, `totalCount`, `aggregates` and groups.
- `DataTable` uses TanStack Table v9 with manual sorting, paging, filtering and grouping, so the server does all four. Keyset paging shows Previous and Next, not page numbers; "Rows 51 to 100 of 500" comes from a page counter in the URL plus `totalCount`. Sortable headers come from the codegen const enum `<T>SortField` and set `aria-sort`. Lists without `totalCount` (append-only lists such as the audit list) show Previous and Next only.
- Group by: the toolbar's "Group by" picks one `<T>GroupBy` value; the table renders group rows from `groupedAggregates` (key, count, sums), and expanding a group loads its rows with the key added to the filter. Filter chips show counts from the same `groupedAggregates` call.
- Search is trimmed and at most 100 characters; page size is 1 to 100 with 25 as default. These limits come from the server; the UI does not offer other values.

### Detail pages and the History tab

`EntityDetailPage` renders General, History and slot tabs (Comments come later). A hidden or unknown entity shows the not-found state, because owners throw a typed `NOT_FOUND`. `HistoryTab` reads the audit trail's field diffs for record-class tables only, filtered by the reader's field permissions, with labels from the entity's definition ([0013](../adr/0013-audit-trail-written-in-the-command-transaction.md)). Diff values are formatted by the field's kind in the definition: instants in plant time, local dates and times as dates and times, metric values with the canonical unit symbol and display decimals, and an `_entry_value` and `_entry_unit` pair as one value, all with the plant's presentation values ([0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)). Draft tables and operational logs have no History tab.

### Forms

- `useZodForm` (in `@northmes/ui`) binds react-hook-form to a Zod contract. `useCommandForm({ contract, mutation, entity?, optimistic? })` (in `@northmes/web-sdk`) binds it to a command mutation: it maps `fieldErrors` to fields, keeps entered values after a server error (WCAG 3.3.7), announces success, and accepts an optional `optimisticResponse`. Station mutations never use `optimisticResponse`. The form validates `contract.fields`. `useCommandForm` adds `id` (a new uuidv7 for target `new`, `entity.id` for `existing`), `expectedVersion` from `entity.version`, and the shared reason argument. Form field names equal the schema paths. An input edited in another shape is one field component bound to one path (a plant date-time field for a `LocalDateTime`, `QuantityInput` for `{ value, unit }`), never a second schema or a `toInput` step.
- One function in `@northmes/web-sdk` maps every `fieldErrors` entry, from Zod or from a DomainError. The react-hook-form name is the path joined with a dot. An entry with no registered field goes to `root.server` and the error summary. No form keeps a map from issue paths to field names.
- Every input goes through `Field`, which wires label, description, `aria-invalid` and `aria-describedby`. On submit an error summary at the top receives focus and links to each field. Messages state the rule and the fix ("Scrap can be at most 37, the remaining quantity").
- Labels carry units ("Good quantity (pcs)"). Date, time and number fields parse with the `@northmes/contracts` helpers for the plant's presentation values and show a format hint; date fields take theirs from `dateFormatHint` (see [Time, numbers and units](#time-numbers-and-units)).
- Updates send `expectedVersion`; `core.version_conflict` shows an inline conflict message with a way to reload the entity, and the entered values stay.
- Every mutation accepts the shared optional reason input. `ConfirmDialog` asks for a reason where the command requires one (break lock: 3 to 500 characters).
- Create-type commands send a client-generated uuidv7 id, so a retry after a restart is harmless.

### Settings

Settings are `defineSettings` Zod schemas in a module's contracts package, stored at company and plant scope in audited tables and rendered by `SettingsForm` ([0022](../adr/0022-shared-building-blocks-packages-the-master-data-kit-settings-and-generators.md)). Every field needs a label and a description in its schema metadata; a field without them is refused at boot. A module's settings page lives in that module's remote, because dependencies point toward core and core cannot import another module's contracts. Behaviour switches that look like infrastructure, such as a connector's live write-back, are settings commands in this same UI, never environment variables. Installation-wide switches, such as enabling `/mcp`, have no page: `northmes installation set` changes them on the host ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).

### Page states

| State | Component | Content |
|---|---|---|
| Loading | `LoadingState` | Skeleton that matches the populated layout, rendered by the same component as the populated state; `main` carries `aria-busy` |
| First run | `EmptyState` | The action that creates the first item |
| Filtered empty | `EmptyState` | "Clear filters" |
| Not found | `EmptyState` | "Back to <list>" |
| Forbidden | `EmptyState` | What permission is missing, without data |
| Error | `ErrorState` | Text error with the correlation id and a way out |

Every data-bound region designs and tests all of its states.

### Time, numbers and units

Dates, clock times and numbers follow the plant's presentation settings: one `core.presentation` schema in `@northmes/core-contracts` on the settings kit (see [Settings](#settings)), with three fields ([0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)). The company sets each field and a plant can override it. The server resolves each field from the plant value, then the company value, then the default, and `/api/v1/web/modules` returns the resolved values with the plant's `timeZone`. The settings change how values are shown and typed, never what is stored or sent.

| Field | Values | Default |
|---|---|---|
| `dateFormat` | `iso` (2026-10-25), `dmyDot` (25.10.2026), `dmySlash` (25/10/2026), `mdySlash` (10/25/2026) | `iso` |
| `hourCycle` | `h23` (14:05, and 00:05 after midnight, never 24:05), `h12` (2:05 pm) | `h23` |
| `numberFormat` | `spaceComma` (1 234,5, grouped with U+00A0), `commaPoint` (1,234.5), `pointComma` (1.234,5) | `spaceComma` |

- All formatting goes through pure functions in `@northmes/contracts` (subpath `format`), so the web, the station, the server and later reports print the same strings: `formatPlantDate`, `formatPlantTime`, `formatPlantDateTime`, `formatPlantDay`, `formatIsoWeek`, `formatNumber`, `formatMeasure`, `measureAccessibleName` and `formatQuantity`, and the parsers `parseNumber`, `parsePlantDate`, `parsePlantTime` and `dateFormatHint`. The shell fills `PresentationProvider` in `@northmes/ui` from `/api/v1/web/modules`, so the shell and every remote read one context through the `@northmes/ui` singleton and boot needs no extra query. `DateTimeText`, `MeasureText`, `NumberField`, `QuantityInput` and the date input read it, and `usePlantTime()` in `@northmes/web-sdk` returns bound formatters.
- The formatters use one base locale, `en-GB-u-ca-gregory-nu-latn`, for English text parts: month and weekday names, day period and short zone names. They set `hourCycle` explicitly, pass component options only (never `dateStyle`, `timeStyle` or `toLocaleString` defaults, because native Temporal and `temporal-polyfill` differ in them) and assemble numeric layout from `formatToParts`. No code uses the process or browser default locale. Intl instances are created lazily and cached per zone and options. When General Translation arrives, the base locale follows the UI language and the settings still own the layout. A lint fails on `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.DurationFormat`, `toLocaleString`, `toLocaleDateString` and `toLocaleTimeString` outside `packages/contracts/src/format/` ([0024](../adr/0024-time-utc-instants-plant-wall-clock-temporal-and-the-clamp-resolver.md), [0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)).
- `core.plant.time_zone` is the only zone. No settings schema has a time zone key, and `core.presentation` refuses one. `formatPlantTime` formats instants in the plant zone and adds the short zone name when the offset differs from the hour before or after (DST). Screens show plant times with a zone label when the browser zone differs from the plant zone.
- Date and time inputs take plant-local values and are labelled with the zone. They accept ISO dates and 24-hour times under every setting and refuse impossible dates such as 2026-02-31. Only the server turns a local date-time into an instant.
- Weeks start on Monday everywhere, date pickers included. Week numbers follow ISO 8601 and pair `yearOfWeek` with `weekOfYear` through `formatIsoWeek`: 2026-W53 in group keys and lists, W53 on board ticks where the year is shown. The first day of the week and other week numbering are not settings in release 1, because the SQL week buckets and the calendar anchors are Monday-based. Trigger: a plant in a region with Sunday or Saturday weeks.
- `formatNumber` rounds to at most the given decimals, drops trailing zeros, groups from four digits, uses the group and decimal signs of `numberFormat` and writes the minus as ASCII U+002D, so copied values paste into spreadsheets. `parseNumber` accepts the setting's decimal sign, and its group sign only between groups of three; under `spaceComma` a point also reads as the decimal sign. Other input is refused with the expected form in the message. `formatQuantity` passes the `numeric(18,6)` string to `Intl.NumberFormat`, which formats strings exactly.
- A form or detail field shows the entry value in its entry unit when one exists, else the unit in the screen's design. A list column or board field shows one unit, named in its header or label and chosen in the screen's design, and passes it as the GraphQL unit argument (for example `cycleTime(unit: PIECES_PER_HOUR)`). Release 1 has no preferred-unit setting. Display decimals come from the unit catalog. Article quantities show in the article's stock unit.
- The unit-aware number input parses with the plant's number format and sends the value with its unit, and the server converts ([0023](../adr/0023-si-units-with-a-northmes-unit-catalog.md)).
- A contract validates a measured input in the unit the person typed: `{ value, unit }` with a finite value and a unit of the field's dimension, through `measured(dimension, { min?, max? })` in `@northmes/contracts`. `min` and `max` are canonical values carried as metadata. The pipeline converts the value, then checks the limits. A failure returns `fieldErrors` at the field's path with the limit stated in the unit the person typed. The browser shows that message after submit and never converts. A cross-field rule between measured fields is a handler check that throws a `DomainError` with `fieldErrors`, never a refinement ([0062](../adr/0062-web-form-contracts-url-view-state-and-module-link-manifests.md)).
- Presentation settings never reach machine-readable output. GraphQL, REST, MCP tools, events, the audit export and the rollback CSV carry ISO 8601 instants with offset, the `Local*` scalars, and canonical values with a point decimal and no grouping ([0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)).

## Master-data kit UI

One `defineMasterData` definition in a module's MIT contracts package yields the register's GraphQL types and list, the form, the picker and the lookup ([0022](../adr/0022-shared-building-blocks-packages-the-master-data-kit-settings-and-generators.md)). The web side:

- `masterDataRoutes(definition, link, overrides)` returns the list, detail and create and edit routes as `screenRoute` entries under the register's link manifest entry (for example `coreLinks.tools`), so paths, title, nav entry and permission come with them.
- List: `EntityListPage` with `DataTable`, columns, search, filters and sorts from the definition's list declaration, and an archived toggle (`archived=1`, `includeArchived` on the server).
- Detail: `EntityDetailPage` with General (sections from the definition), History and slot tabs.
- Form: `EntityForm` from the definition's fields, with `ui` hints from field metadata (`textarea`, `swatch`). Codes are unique per scope; the server's `core.code_taken` maps to the code field.
- Archive and restore: `ConfirmDialog` with an optional reason. Writes to an archived row return `core.archived`, shown as a conflict.
- Picker: `<MasterDataLookup definition={tool} />`. Another module renders it with the owner's generated lookup documents from the owner's contracts package, so no module writes its own picker.
- Translatable names use `localizedText`; the form edits the name and its translations, and lists render the resolved name with `lang` (see [Language](#language)).

The kit is built with equipment groups and tools first, because they differ in fields and allowed scope levels. Further release 1 registers are warehouses, customers and equipment. Escape levels are documented and counted: 0 changes the definition, 1 adds fields, commands, tabs or row actions, 2 replaces one screen with `masterDataRoutes(def, link, { list: ToolList })`, 3 leaves the kit. If three of the first five registers need level 2 or 3, the kit is reworked before more registers use it. Articles, routings, operation equipment and calendars are not registers; they use `EntityListPage`, `EntityDetailPage` and the command forms directly.

## Accessibility: WCAG 2.2 AA

The shell, every remote, the board and the station target WCAG 2.2 AA, plus EN 301 549 V4.1.1 clauses 9.7 (user preferences) and 12.3 (accessibility documentation) for public tenders ([0021](../adr/0021-accessibility-target-wcag-2-2-aa.md)). Conformance covers full pages, so a plugin's slot content is part of the page; plugins must pass the same suite, and the conformance statement covers core modules only.

### Shell services

- `<html lang="en">`, landmarks (`header`, `nav`, `main`, `aside`) and a "Skip to main content" link as the first focusable element (2.4.1). On a settings page the skip link also passes the settings navigation inside `main`.
- Page titles in the form "Planning board · Plant A · NorthMES", specific part first (2.4.2). `screenRoute` requires a title. Placeholder routes, the error component and the reload dialog have a title and an `h1`.
- Focus on route change (2.4.3): on `onRendered` with `pathChanged`, `focusPageHeading` waits one frame, focuses the `h1` and falls back to `main`. Search parameter changes (filters, zoom, `?view=table`) do not move focus.
- Two live regions, polite and assertive, created in `index.html` outside `#root` with explicit `aria-live` and `aria-atomic`, so they keep working while a modal is open and are one DOM singleton across all remotes.
- The help menu (3.2.6), the stable sidebar order (3.2.3) and the "All pages" index (2.4.5).

### Moving board blocks without dragging (2.5.7, 2.1.1)

A keyboard path alone does not meet 2.5.7; a single pointer must also be able to move a block without dragging. These ship in the same increment as dragging ([0021](../adr/0021-accessibility-target-wcag-2-2-aa.md), [07-production-planning.md](07-production-planning.md)):

- Details: a double click or Enter on a block opens Details, a modal Sheet over the board (Krister, 2026-10-17; plan 18 describes its content). Move in its actions menu starts move controls in the drawer: "Earlier" and "Later" step one snap slot, "Previous machine" and "Next machine" step through the allowed machines, and Apply goes through the same draft move as a drag.
- Block menu: reachable by click, by the context-menu key and by Shift+F10. It lists Move, Lock or unlock, Break lock and Open order. Every keyboard command on the board also appears there, so letter keys are never the only path. Move opens a dialog that lists every allowed machine; the job order table view uses the same Move dialog.
- Keyboard move mode: `M` on a focused block enters move mode; Left and Right step one snap slot, Up and Down step through allowed machines and skip collapsed groups, Enter commits to the draft, Escape cancels. Focus stays on the moving block. After a commit, focus returns to the block by id.
- Panning and zoom: native scrollbars stay visible; the toolbar has "Earlier", "Later", "Now" and "Go to date"; zoom has buttons next to Ctrl+wheel.
- Pointer cancellation (2.5.2): a drag commits on pointer up, and Escape cancels before release.
- Click-to-place is a cut candidate, because the detail panel and the Move dialog already meet 2.5.7.

The board is an ARIA grid with roving `tabindex`: each machine is a `row` with a `rowheader` and one `gridcell` per block in time order; a machine without blocks in range has one focusable "No jobs in this range" cell; virtualized rows set `aria-rowcount` and `aria-rowindex`; the range extractor keeps the focused row and the move preview's row mounted. Keys: Tab enters at the selected block and leaves the grid; Left and Right move along the row; Up and Down go to the nearest block in time on the adjacent row; Home and End; Page Up and Page Down; Enter opens the detail panel. Blocks hold no interactive elements. Letter commands work only while a board cell has focus (2.1.4).

### Target size (2.5.8)

- Every interactive control is at least 24 by 24 CSS px. A CSS variable `--nm-target-min` (24 px by default, 44 px in the station layout until a glove test on pilot hardware sets the final value) drives every `@northmes/ui` interactive primitive, so shell chrome and plugin panels follow ([0033](../adr/0033-online-operator-station-in-the-production-start-module.md)).
- The checkbox is 16 px; it gets a 24 px hit area.
- Every board block is at least 24 px tall. A block narrower than 24 px stops being its own target: adjacent narrow blocks merge into one cluster target whose accessible name includes state counts ("4 jobs, 07:00 to 09:10, 2 late, 1 being edited by Alex Lund"). Activating it opens a popover list with one 24 px row per block, each with its own menu and Move action.
- Each machine row header has a "Blocks on this machine" button that lists the row's blocks in the loaded range, as an equivalent control on the same page. The design does not rely on the Essential exception.
- axe's `target-size` rule is disabled by default; the `wcag22aa` tag in the test configuration turns it on.

### Color and contrast (1.4.1, 1.4.3, 1.4.11)

- Color groups but never carries state. On the board the fill is always the order color; no state maps to a hue at any density.
- Each state has an icon or line style drawn in the block's text color, text in the accessible name and a line in the hover card:

| State | Visual cue besides color | Name text |
|---|---|---|
| Hard locked | Padlock icon, solid 2 px inner border | "locked" |
| Held by another planner | That planner's initials badge, dashed border | "being edited by <name>" |
| In my draft | Pencil icon, double border | "changed in your draft, not saved" |
| Proposed by the assistant | Spark icon, dotted border | "proposed by assistant, not reviewed" |
| Started | Play icon and a progress bar along the bottom | "started, 40 of 120 pcs" |
| Late | Clock icon | "late by 2 days" |
| Material warning | Warning triangle | "material short" |
| Conflict | Striped edge | "overlaps <job>" |

  The overdue and finish-pending states get their cues in the board design task under the same rule. At the narrowest density, icons do not fit; the state then lives in the accessible name, the cluster popover rows and the hover card.
- Block text is pure black or pure white, whichever contrasts more with the fill (`textColorFor` in `@northmes/contracts`). That choice reaches at least 4.58:1 for every sRGB fill, so any user-picked color passes 4.5:1. A property test checks it over random colors and the 20 palette colors.
- Every block has a 1 px border in the `block-border` token and a 1 px gap to its neighbors, so the block edge reaches 3:1 against the lane whatever the fill. In the light theme `block-border` equals the foreground token; in the dark theme it is a light token of its own, because the background token measured only 1.02 to 1.05:1 against the dark lane in the D1 variations round (Graphite's dark `block-border` measures 9.77:1).
- The focus ring is two-tone: a 2 px outline in the foreground token plus a 2 px ring in the background token, so one of the two contrasts with any fill.
- In forced-colors mode, borders, icons and line styles keep states readable. Only color swatches use `forced-color-adjust: none` (EN 301 549 clause 9.7).
- Under `prefers-reduced-motion: reduce`, scrolling to a row does not animate, block moves do not animate and toasts do not slide.

### Live regions and status messages (4.1.3)

- `announce(message, { politeness })` writes to the shell's polite or assertive region through a short queue that clears and then sets the text, so a repeated message is read again and two calls in one tick arrive in order.
- `notify()` sends to sonner only, never also to `announce()`. Toasts only echo what is visible elsewhere; they never hold the only copy of a message or the only Undo, and errors stay inline until fixed.
- Board messages: each move-mode step is a polite message such as "Press 4, Tue 6 Oct 07:30 to 11:45. Not saved.", debounced to about 300 ms; a commit uses the times the server returns. Refusals are assertive and specific ("Cannot move 1001.10: locked by Alex Lund since 09:12."). Realtime events are announced only when they concern this planner: the focused block moved, a lock this planner holds was broken (assertive), or a draft row now conflicts. Autoplan status arrives as polite messages backed by a visible status line.

### Pause live updates (2.2.2)

The board and the job order table view have a "Pause live updates" control inside planning. While paused, both render from a frozen block model taken at pause time; the planner's own draft operations and autoplan results apply to it by id; a counter reads "12 changes waiting"; Resume rebuilds the model and refetches the visible range. A broken lock or a draft conflict still announces while paused. The `planning/board/side/v1` slot props carry `paused` so a widget can honor it. Whether the product owner wants pause at all is open; see [16-open-questions.md](16-open-questions.md).

### Time limits (2.2.1)

- Every time limit the app sets warns at least 20 seconds before it ends, extends with one action and allows unlimited extensions.
- Station idle sign-off: the idle limit is at least 120 s and the warning starts 30 s before sign-off in a modal dialog; "Stay signed in" resets the client timer and says entries are kept. The server's limit is a backstop at the client limit plus 15 minutes or the end of the shift. The client idle timer does not fire while a station command is in flight.
- Soft lock expiry: the board warns before a lock expires and offers a one-action extension. The draft is autosaved to the server, so expiry releases locks and never discards moves ([0029](../adr/0029-per-planner-drafts-soft-locks-and-the-plan-revision.md)).

### Focus (2.4.3, 2.4.7, 2.4.11)

- Dialogs return focus to their trigger. Opening the chat panel moves focus to its input; Escape or Close returns focus to the trigger.
- If the focused block is moved away by another planner, focus goes to the nearest block in the same row and an announcement says why.
- One Escape stack on the board: hover card, popover, move mode, the Details drawer; each press closes one layer, and modal dialogs sit on top.
- The hover card opens after a short delay on hover and at once on focus, closes on Escape without moving focus, stays open while the pointer is over it, and holds no interactive content. Every hover field is also in the detail panel (1.4.13).
- Focus not obscured: the board scroller sets `scroll-padding-top` and `scroll-padding-left` to the sticky header height and machine column width and passes the same values to the virtualizers; the page scroller sets `scroll-padding-top` for the top bar. Details covers the board as a modal Sheet, so no focused block sits under it, and toasts sit away from the board and form areas.
- Focusing a block scrolls it into view and does nothing else (3.2.1); panels open on Enter or click.

### Forms and sign-in (3.3.x)

- Errors: text next to the field, `aria-invalid`, `aria-describedby`, and an error summary that receives focus on submit (3.3.1, 3.3.3).
- Saving a draft, breaking a lock and releasing an order show a review or a confirmation first (3.3.4). Station reports are corrected through a correction entry.
- Redundant entry (3.3.7): forms prefill from context and keep entered values after a server error.
- Accessible authentication (3.3.8): `autocomplete` on `username`, `current-password`, `new-password`, `email`; paste and autofill allowed; a show-password toggle; no CAPTCHA anywhere. At the station, badge-only sign-in is the default; a PIN, when enabled, is one `<input type="password" inputmode="numeric" autocomplete="current-password">` that accepts paste and autofill, never one box per digit.
- Badge capture: the station sign-in screen focuses its badge field with a ref. There is no global key listener for badge input (2.1.4 and speech input). Enter in a station number field never submits; only the Send button does. Details in [09-operator-station.md](09-operator-station.md).

### Reflow, zoom and text spacing (1.4.10, 1.4.4, 1.4.12)

- At 320 CSS px wide only the board grid and data tables scroll in two dimensions, each inside its own container. Toolbars collapse into a menu, filters wrap, the detail panel becomes a full-width sheet and the chat panel a modal sheet.
- The sticky machine column is capped at about 40 percent of the board width and truncates names, which stay complete in the row header's accessible name.
- Row heights and block font sizes use `rem`; the virtualizer re-measures on resize. No `maximum-scale` or `user-scalable=no`.
- Text containers have no fixed heights except board blocks, which truncate and expose the full text in the accessible name, hover card and detail panel.

### Language

The UI ships in English only ([0053](../adr/0053-translation-english-first-general-translation-later.md)). Dates, clock times and numbers follow the plant's presentation settings, not the UI language (see [Time, numbers and units](#time-numbers-and-units)). User-facing text stays literal in JSX and labels are plain strings, so wrapping them for General Translation (`gt-react`) later is mechanical. Translatable master data keeps a translations column from its first migration (`localizedText`: `name` plus `translations` of field, locale and text; resolution by exact tag, then base language, then default). A company data-language setting gives master data text its `lang` attribute (3.1.2), and translated values carry their translation's `lang`. Board block names are built through `aria-labelledby` from visible spans that carry `lang` plus visually hidden spans for times and states, so an article name in Swedish keeps its language inside an English name.

### AI chat panel

The chat panel follows [0035](../adr/0035-ai-provider-port-with-customer-configured-providers.md) and [10-ai-and-agents.md](10-ai-and-agents.md):

- A Stop button shows while streaming. The streaming message renders outside any live region with `aria-busy`; the finished message is appended once to a `role="log"` list.
- Model Markdown headings map to `h3` to `h6` under the panel's `h2`, so the page keeps one `h1`. Tool results render as tables with `caption` and `th`. Links print as plain text with the full URL; only same-origin paths stay clickable. No raw HTML and no remote images.
- Each assistant message carries a visible "AI-generated" label inside its accessible name. A fixed text sits in the chat header and in the proposal review: "Written by an AI assistant. Check before you commit." No setting removes it.
- The request carries `answerLanguage`, and each message element gets `lang`. Errors go to the polite region and the prompt stays in the text area. Auto-scroll happens only when the reader is at the bottom.
- With no provider configured, the feature is off and the panel is hidden.

### Gates and tests

| Gate | Where | Fails on |
|---|---|---|
| Biome a11y rules (recommended set at error) | Every web package | Static JSX violations; `noAutofocus` stays on, and the station badge field uses a ref |
| Component a11y tests in a Vitest browser-mode project | `packages/ui`, kit routes, board fixtures | axe violations (happy-dom cannot run axe's contrast rule); first tests: `Field` wiring, `IconButton` name, `HoverCard` focus and Escape, board key handling on a fixture grid, cluster merging at a given width, `textColorFor` |
| Token contrast test | `packages/ui` | A token pair below 4.5:1 (text) or 3:1 (non-text) in light or dark; runs before the first component |
| Per-remote route harness | Each remote | A leaf route without a title; a nav entry on a route without a title; a link manifest entry without a matching route |
| Playwright route suite | e2e | Enumerates `router.routesById` at run time with the example plugins enabled; per route: axe, a unique title, exactly one `h1`, first Tab focuses the skip link and the skip link moves focus into `main` |
| axe per route and state | e2e | Tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`; states include board loaded, move mode, detail panel open, cluster popover open, station form with errors, idle warning shown; `incomplete` results are reported, not failed |
| `ci / a11y` | Required job from the first board pull request | `e2e/a11y/board.axe.spec.ts` over the populated, locked block, move mode and paused states |
| Keyboard-only flows | e2e, no `page.mouse` | Planner move by keyboard and Save with review; single-pointer move through the detail panel and the Move dialog with no `mouse.down` followed by `mouse.move`; table view sort and Move; break lock from a second context; station badge sign-in, invalid quantity, error summary, idle warning with `page.clock`; `toMatchAriaSnapshot()` of the board grid; focus-not-obscured sampling with `document.elementsFromPoint` |
| Media runs | e2e | Flows repeated with forced colors, reduced motion and dark scheme |
| Reflow check | e2e | At 320 by 640, `scrollWidth` greater than `clientWidth` outside the board and table containers |
| `forced-color-adjust` grep | CI | Any use outside the swatch components |
| Manual NVDA pass | Planner-class Windows PC | One pass on the board core, one before the pilot install |

An axe exclusion needs a linked issue and an expiry date. The docs site gets an "Accessibility" page: target, tested browser and screen reader pairs, board keyboard commands, how to pause live updates, known issues and how to report a problem (EN 301 549 clause 12.3).

## Design tokens

The token base is shadcn's neutral theme with these fixes, in light and dark ([0020](../adr/0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md)):

| Token | Fix | Criterion |
|---|---|---|
| `--input` (input borders) | OKLCH lightness 0.669 or lower in light, 0.478 or higher in dark | 1.4.11 |
| Focus indicator | A separate `--focus` token used without the `/50` opacity, or the two-tone ring | 1.4.11, 2.4.7 |
| `--muted-foreground` | Lightness 0.547 or lower where it sits on `--muted` | 1.4.3 |
| Accent text, link text | At least 4.5:1 against their backgrounds | 1.4.3 |
| Decorative `--border` on cards | May stay light; 1.4.11 applies only to boundaries that identify a control | |

Internal research note 21 measured the shadcn defaults: they fail 1.4.11 for `--input` (1.26:1 light) and for the `ring/50` focus ring (1.54:1 light, 1.87:1 dark), and `muted-foreground` on `muted` is 4.34:1 in light. The design project's default bound design system, Broadsheet, also fails 1.4.3 for links, primary buttons and muted text, has no dark theme and loads fonts from a CDN, so it is not used.

Rules:

- `@northmes/ui` is the source of truth. Tokens are oklch CSS variables in `:root` and `.dark`, mapped with `@theme inline` in the published `theme.css` (see [CSS rules](#css-rules)). The first token task settles the other file names in `packages/ui`.
- The token contrast test reads the token values and asserts a declared list of pairs in both themes with `culori`: `toGamut("rgb", "oklch")` first, then `wcagContrast`. Text pairs need 4.5:1; input border, focus ring halves and block border on lane need 3:1.
- NorthMES tokens on top of shadcn: order status, lateness, lock owner, board tokens, equipment group colors and the 20-color order palette. The palette values are set in design task D1.
- Fonts are self-hosted and bundled; the app makes no CDN calls. Icons come from `lucide-react` through `@northmes/ui`. Nav entries and manifests name an icon by its lucide-react component name from `navIconNames` in `@northmes/contracts`, and `NavIcon` in `@northmes/ui` renders it ([0067](../adr/0067-plant-switcher-across-companies-nav-icons-by-lucide-name-and-a-top-bar-slot.md)).

## Claude Design per task

Every UI task starts from an approved design page, made between `create_task` and `move_to_ready` in a Claude Code session outside handoff runs ([0049](../adr/0049-delivery-workflow-handoff-thin-vertical-slices-and-claude-design-per-task.md), [13-delivery-and-github.md](13-delivery-and-github.md)). Claude Design moved into Claude Artifacts on 2026-09-16, and standalone Claude Design closes on 2026-12-14. A new page is a Design artifact built on the [NorthMES design system](https://claude.ai/artifact/65vYss7WbTHUytBjyWEJHy), and its approved source is exported to `docs/design/project/` ([0079](../adr/0079-design-pages-as-artifacts-on-the-northmes-design-system-with-the-approved-source-in-the-repository.md)). The NorthMES project from standalone Claude Design was copied to `docs/design/project/` on 2026-10-14, with the etags of the pages approved there.

```mermaid
flowchart LR
  A["Task in Shaping<br/>Design: pending"] --> B["Design session<br/>Claude Code with the Artifact tool,<br/>page on the NorthMES design system"]
  B --> C["Review with artifact comments"]
  C -->|changes| B
  C -->|approved| D["Record approval: artifact URL and version,<br/>page source in docs/design/project/{area}/,<br/>PNGs and build notes in docs/design/{area}/,<br/>Design section in the issue"]
  D --> E["move_to_ready"]
  E --> F["handoff run: the operating session<br/>compares the artifact version at the plan gate"]
```

### Order of design work

Status on 2026-10-05: a variations round of five look-and-feel directions (`ui/explorations/ui-d1-directions.dc.html` in the design project) chose Direction A, Graphite (`ui/explorations/ui-d1-direction-a.dc.html`): IBM Plex Sans for interface text and IBM Plex Mono for numbers, both under the SIL Open Font License and self-hosted in the product, a 6 px corner radius and 36 px controls. D1 builds the token base and the contrast table from it. Decided with the direction (Krister, 2026-10-05): IBM Plex Mono stays the font for numbers, because numbers use digits and Latin letters, which it covers; every screen, stations included, defaults to the light theme, and each user or station can switch to dark; the primary stays near-black (`#22272c` light, `#e9ebee` dark), so the order colors carry the color on the board; D1 removes the Broadsheet design-system binding from the design project and keeps the project and its pages. The theme choice is stored per browser in `localStorage` under one key, and the shell entry applies it before the first render. It is not a setting and is not audited, because it changes no behaviour ([0051](../adr/0051-regulated-readiness-no-regret-rules.md) rule 6). A station keeps its choice per device ([0061](../adr/0061-presentation-settings-for-dates-clocks-and-numbers-with-one-pinned-locale.md)).

1. D1 tokens and contrast: settle the bound design system (remove the Broadsheet binding or move to a new project), the token base with the fixes above, the contrast table per pair with ratios from the repository test, the order palette and group colors, the block text rule, the state marker set, the two-tone focus ring, the font and icon set, and the shadcn components in every state, including the 24 px checkbox hit area.
2. D2 shell and navigation: sidebar with core, module and plugin sections in a stable order, collapsed rail with nav icons and 320 px sheet; top bar with the sidebar trigger, breadcrumb (company and plant crumbs), page actions slot and help menu, drawn with and without the bell; user menu at the foot of the sidebar; plant switcher at the top of the sidebar as a menu of links grouped by company; the admin frame at `/admin` and the plant list at `/`; skip link and landmarks; title pattern; module unavailable placeholder and error panel; the station frame. The settings area of design task #313 later replaced the admin frame ([shell-313-settings-variations.md](../design/shell/shell-313-settings-variations.md)).
3. D3 planning board and D4 operator station, in either order once D2 is approved. New kinds of screens get a variations round (three or more options) before the spec page.
4. The canonical list and form page for core master data, because most release 1 screens outside the board are lists and forms.
5. The onboarding wizard for a company and a plant, with a variations round, under E06-S14, once production planning is built ([0066](../adr/0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md)).

After that, design only what the next task needs.

### What every design page contains

- A header frame: owning issue, area or module id, route (for example `/$plant/planning/...`), primary persona from the persona list in [README.md](README.md) (Planner, Operator, Plant admin, Plugin developer, Maintainer, Hosting partner), acceptance criteria, assumptions and open questions.
- States: populated; empty with the action that creates the first item; loading as a skeleton of the populated layout; error with a way out; forms with field errors, the error summary and a server error that keeps values; and the domain states (for the board: committed, in my draft, held by another planner, hard-locked, started, proposed, conflict, late, overdue, finish-pending, material warning).
- Widths: planner pages at 1280, 1440 and 1920 px plus a 320 px reflow frame; station pages at 1280 by 800, 1920 by 1080 and portrait.
- Light and dark themes.
- A long-strings frame with German or Finnish labels and data at full length.
- Keyboard and focus frames: tab order, keys, where focus goes after each action, the focus ring, and the sticky offsets that keep focus visible.
- Build notes, marked as not part of the UI: the NorthMES primitive or component for each element by its export name (not UI SDK, Base UI or Radix APIs), tokens used, ARIA roles, accessible names and announcements, slot ids and what a contribution may render there, the WCAG 2.2 criteria that apply by number, and the final English copy (labels with units, error messages that state the allowed range, button and page titles).

Approved pages live in area folders in `docs/design/project/`. `ui/` holds the styles (`ui/tokens.css` and the D1 page) and `ui/explorations/` the D1 direction round; `shell/` holds the shell pages and the shared frames; each module id gets its own folder (`planning/`, `production-start/`, `core/` and so on) when its first page lands. A page is named `<area>-<issue>-<slug>` and sits in the folder of its area, where `area` is `ui`, `shell` or a module id; the prefix maps to `packages/ui`, `apps/web` or `modules/<id>/web`. Pages approved in standalone Claude Design end in `.dc.html`, link the tokens as `../ui/tokens.css` and load each folder's `support.js`; a new page is the exported source of its artifact and ends in `.html`. A page draws its states as frames inside it, not as separate pages. Every module page draws the approved shell frame (`shell/Shell.dc.html`; station pages draw `shell/StationFrame.dc.html`); a new page redraws it from those approved pages until the design system has a shell component. States the shell owns, such as the module unavailable placeholder, are drawn once in a shell page. `docs/design/project/README.md` is the index of pages: each page has a row with its path, issue, status and its approval, an etag for pages approved in standalone Claude Design and the artifact URL and version id for new pages. An approved page is frozen; a later change is a new page under a new issue number.

### Approval and what the implementer takes

- Artifacts have no approval state. Approval is recorded as the artifact URL and the version id of the publish labelled "approved #<issue>", the page source of that version exported to `docs/design/project/<area>/`, PNGs of each frame in light and dark at the frame width plus the build notes committed to `docs/design/<area>/` on main, and a Design section in the issue that names the page, the URL, the version id, the frames this task implements and the PNGs. Pages approved in standalone Claude Design keep their etag as the approval record.
- A UI task moves to Ready only when its design is approved (definition of ready).
- Before a UI task's run starts, and again before Krister answers its plan gate, the operating session reads the artifact and compares its current version with the approved version id; on a mismatch it asks whether the new version is approved. For a page approved in standalone Claude Design, the repository copy is final and there is nothing to compare.
- The implementing agent takes layout, region order, states and their transitions (one test per state), copy text verbatim, the keyboard model and slot placements. It does not take markup, class names, inline styles, token values, canvas icons or demo numbers. A value on the page that is not a token is a question, not a new color. Controls that lead nowhere in this task are left out and named in the pull request.
- When a design and the accessibility rules in this document disagree, the rules win, and the design is fixed in a new page version.
- A pull request that changes tokens is not done until a design session republishes the NorthMES design system's tokens and component styles with a change note that names the source commit. The approved D1 `ui/tokens.css` in `docs/design/project/` is not updated, so the pages that link it keep the tokens they were approved with.

## Supported browsers

| Browser | Minimum version |
|---|---|
| Chrome and Edge | 114 |
| Firefox | 128 |
| Safari | 17 |

The floor is declared in `@northmes/web-build`, which sets `build.target` explicitly for the shell and every remote ([0019](../adr/0019-web-shell-with-react-module-federation-remotes.md)). Chrome and Edge 114 and Safari 17 are the first versions with the Popover API, which UI SDK opens its popups with (ADR 0094). `/assets/browser-check.js` shows a plain page on anything older. Chrome and Edge 109 are the last versions on Windows 7 and 8.1, so those systems cannot run NorthMES. Every browser needs HTTPS with a certificate it trusts, because the manifest hash check uses `crypto.subtle`, which exists only in a secure context ([0044](../adr/0044-on-prem-deployment-with-docker-compose-and-mandatory-tls.md)). Stations use a persistent browser profile, never Edge kiosk mode (InPrivate). Pilot IT reports the OS and browser versions on station and planner PCs before go-live. Automated tests run on Chromium; the manual screen reader pass uses NVDA with Chrome or Edge on Windows.

## Node-and-edge screens with React Flow (later)

No release 1 screen is a node-and-edge editor or viewer, so React Flow (`@xyflow/react`, MIT) is not added. The planning board is a resource timeline built in house, its operation links are an SVG overlay for the selected order ([07](07-production-planning.md#planning-board-in-release-1)), and routings and connector mapping are lists and forms. React Flow does not replace any of them. It comes in with the first designed node-and-edge screen, for example a routing editor once routings branch, or a genealogy graph for traceability. That screen brings this work, in this order:

1. The screen gets a variations round, as every new kind of screen does ([Order of design work](#order-of-design-work)).
2. An ADR at status proposed settles where React Flow's JS and CSS live and which layout engine places the nodes. In-repo remotes import no stylesheet ([CSS rules](#css-rules)), so its stylesheet cannot ship inside the remote that uses it. `@dagrejs/dagre` is MIT; elkjs is EPL-2.0, which is on none of the allowed lists of the license policy ([0040](../adr/0040-dependency-license-policy-ci-gate-and-sbom.md)).
3. The dependency comes in its own pull request.
4. A NorthMES wrapper closes the accessibility gaps, each covered by axe and keyboard-only end-to-end tests ([0021](../adr/0021-accessibility-target-wcag-2-2-aa.md)):
   - every node and edge has an accessible name that never contains an id (React Flow's default edge name reads the node ids);
   - messages go through the shell's `announce()` instead of React Flow's own live region;
   - every control meets the 24 px target ([Target size](#target-size-258));
   - focus shows the D1 two-tone focus ring, because React Flow's stylesheet sets `outline: none`;
   - a list or table holds the same content as the main path for screen readers, as the job order table view does for the board.

## Release 1 work list

Each line is a candidate story; the delivery session splits it into thin vertical slices.

| Work | Package | Depends on | Key tests |
|---|---|---|---|
| Shared list, `defineRemoteConfig`, guards, browser floor | `@northmes/web-build` | none | Guard fixture remote that bundles an Apollo subpath fails; fixture remote importing sonner fails naming the package; empty-CSS check |
| Contract, `validateWebModule`, route types, `screenRoute`, `ShellProvider`, `defineModuleLinks`, the slot kinds `region` and `field` with `useHost` | `@northmes/web-sdk`, `@northmes/contracts` | web-build | `validateWebModule` error cases; an implementation whose kind differs from its slot's kind fails; a manifest entry without an implementation fails; `order({ plant: "plant-a", orderId: "a/b" }).href` is `/plant-a/planning/orders/a%2Fb`; an empty `orderId` throws; `define-module-links.test-d.ts` rejects a missing `orderId`, an extra argument, an unknown entry, an undeclared search key and a status value outside the enum |
| Tokens with fixes, focus ring, primitives, token contrast test | `@northmes/ui` | design D1 | Token contrast test; component a11y tests |
| Shell boot, federation instance, placeholders, error component, status route | `apps/web` | web-sdk, ui, design D2 | Playwright contract test: every module validated, every nav entry renders; degraded-path specs; CSP fixture |
| Static mounts, cache headers, `/api/v1/web/modules`, boot file check | `apps/server` | catalog | Disabled module never appears in any browser request; missing file marks the module degraded |
| Shell services: titles, focus, live regions, skip link, help menu, "All pages" | `apps/web`, web-sdk | shell boot | Route suite; `announce` queue tests |
| `createNorthmesClient`, reconnect, build header, reload dialog | `@northmes/web-sdk`, gateway | realtime | Fake-timer test with 20 failed connects; `reconnect-after-outage.spec.ts`; `stale-tab.spec.ts` |
| `/api/v1/web/client-errors` and reporters | `apps/server`, `apps/web` | System health | Module throwing at evaluation creates a row with stage `entry` |
| Plant switch, the switcher grouped by company, the plant crumb | `apps/web`, `apps/server` | module list | One document navigation when the module set differs; `useShell().can()` changes with the plant; plants of two companies render under two group labels |
| Settings area: the `/$plant/settings` route and its landing, `settingsRoutes`, the settings navigation, the Settings button, the sidebar collapse, where `/` sends a user | `apps/web`, web-sdk | module list without `plant`, design #313 | `/$plant/settings` mounts each module's settings routes; a settings page renders the settings navigation and collapses the sidebar to the rail; one plant sends `/` to that plant |
| Onboarding wizard frame, the manifest `onboarding` key, the plant gate in the shell | `apps/web`, web-sdk, core remote | settings area, onboarding tables, production planning (E07-S08, E08-S10) | A company admin of a company in onboarding lands in its wizard; a planner at a plant in onboarding sees the page with the plant's name, for example "Plant D is not open yet" |
| List hooks and `DataTable` | web-sdk, ui | list kit on the server | URL state round trip; group rows; `aria-sort` |
| Page patterns, forms, settings, History tab | ui, web-sdk | audit, settings | Each state per pattern; server error keeps values |
| Master-data kit web part | web-sdk | kit server part | Kit contract suite with equipment groups and tools |
| `pnpm dev` remote orchestration | scripts | stack script | Fresh worktree dev start |
| Example widget remote | `examples/plugin-widget` | slots | `plugin-outside` CI job; N-1 widget build loads |

Board, station and AI panel work is listed in [07-production-planning.md](07-production-planning.md), [09-operator-station.md](09-operator-station.md) and [10-ai-and-agents.md](10-ai-and-agents.md).

## Open points

| Point | Who answers | Working default |
|---|---|---|
| The primitive library; shadcn neutral tokens as the base | Maintainer ([0020](../adr/0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md), ADR 0094) | UI SDK under the NorthMES primitives (ADR 0094); shadcn neutral with the fixes above |
| Is "Pause live updates" wanted | Product owner ([0021](../adr/0021-accessibility-target-wcag-2-2-aa.md)) | Built as described |
| OS and browser versions on station and planner PCs; the planner PC class for the board spike and NVDA passes | Pilot IT | Browser floor above |
| Gloves, screen size and badge reader model at stations | Pilot IT | `--nm-target-min` 44 px at stations |
| Where the UI of the Pyramid connector (integration card, import log, import inbox) and of the AI provider settings (integration cards) lives | Maintainer | Not decided. Core cannot render another module's screens, because dependencies point toward core; the options are a remote per module or contributions to a core Integrations page slot |
| Whether release 1 ships a dashboard and its slot `core/dashboard/widgets/v1` | Maintainer | Working default yes (M-32): the dashboard ships, and the slot is built for the article count example |
| Which module owns scrap reasons, a register in the kit | Maintainer | Not decided |
| Codes case-insensitive; archived rows keep their code | Product owner ([0009](../adr/0009-code-uniqueness-per-scope-with-an-exclusion-constraint.md)) | The kit assumes both |
| Whether "pieces per hour" counts pieces or cycles in the cycle time input | Product owner ([0023](../adr/0023-si-units-with-a-northmes-unit-catalog.md)) | Not decided |

The full list with dates is in [16-open-questions.md](16-open-questions.md); web risks such as the Module Federation plugin's rate of shared-module bugs are in [17-risks.md](17-risks.md).

## Related documents

- [02-architecture.md](02-architecture.md): process roles and the module dependency rules.
- [03-modules-and-extensibility.md](03-modules-and-extensibility.md): manifests, plugins and slot contracts.
- [05-graphql-and-apis.md](05-graphql-and-apis.md): the supergraph, list conventions and subscriptions.
- [07-production-planning.md](07-production-planning.md): the board, drafts, locks and the job order table view.
- [09-operator-station.md](09-operator-station.md): the station screens and their states.
- [10-ai-and-agents.md](10-ai-and-agents.md): the assistant, proposals and provider settings.
- [11-quality-and-testing.md](11-quality-and-testing.md): Vitest projects, Testcontainers and Playwright.
- [12-operations-and-security.md](12-operations-and-security.md): TLS, Caddy, System health.
- [13-delivery-and-github.md](13-delivery-and-github.md): handoff, slices and the definition of ready.
