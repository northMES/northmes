---
status: "proposed"
date: 2026-12-02
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: Krister Johansson (tried UI SDK and chose it for every page, 2026-12-02)
informed: NorthMES contributors and coding agents
release: "1"
needs-confirmation: "maintainer (UI SDK while it is in beta; how UI SDK's CSS meets the content security policy; the order of the migration)"
---

# UI SDK as the component base of the web app, in place of shadcn on Base UI

## Context and problem statement

[ADR 0020][adr-0020] chose shadcn 4 on Base UI (`@base-ui/react` 1.8) as the component base of the web app. On `main` at d55e39a, Base UI is imported by the 19 shadcn primitives in `apps/web/src/ui/primitives/` and nowhere else; the NorthMES components in `apps/web/src/ui/components/` build on those primitives, and 138 screen files in `apps/web/src/modules/` import the kit.

UI SDK is Vercel's library of unstyled component behaviours for agents and people to build components from, published as `@ui-sdk/react` and `@ui-sdk/core` under Apache-2.0 and announced on 2026-11-12 as a beta. On 2026-12-02 Krister Johansson tried it and decided that the web app moves to it on every page, replacing the shadcn primitives and the components built on them, so that people and coding agents build NorthMES's components and views on one base.

This ADR decides the component base of `apps/web`, `@northmes/ui` and every module's web part, how UI SDK meets the content security policy, and how the app moves over. It changes part of ADR 0020 and leaves the rest standing.

## Decision drivers

* Krister's decision of 2026-12-02: UI SDK on every page, replacing everything built on shadcn and Base UI.
* One component base that coding agents can extend: UI SDK ships an agent skill and an agent bridge, and its parts are composed in the repository's own code.
* The page runs under `style-src 'self'` (`apps/backend/src/web/shell.controller.ts`), and the app targets WCAG 2.2 AA ([ADR 0021][adr-0021]).
* Plugins build against the shared web packages ([ADR 0075][adr-0075]); a breaking change in the component base must not reach them unannounced.
* Every pull request is small enough to merge on its own, and every screen keeps working between pull requests.
* The tokens in `apps/web/src/styles/tokens.css` and their contrast fixes stay the single source of every colour ([ADR 0079][adr-0079]).

## Considered options

* UI SDK as the only component base, moved to one primitive per pull request
* UI SDK as the only component base, moved in one rewrite pull request
* Keep shadcn on Base UI

## Decision outcome

Chosen option: "UI SDK as the only component base, moved to one primitive per pull request", because it gives every page the base Krister chose while each step stays small, reviewable in Argos and reversible, and no screen breaks in between.

### Changes to ADR 0020

In "Components and forms", the first two points are replaced by these:

* `@ui-sdk/react` with `@ui-sdk/core` is the one component base of the web app. The primitives in `apps/web/src/ui/primitives/` are NorthMES's own files built on UI SDK parts and styled with Tailwind 4 and the tokens; the shadcn CLI and `apps/web/components.json` are removed once the last shadcn primitive is gone.
* Module and plugin code never imports `@ui-sdk/*`, `@base-ui/*` or Radix directly. Components, forms, tables, toasts and virtualization come through `@northmes/ui` exports, which are NorthMES components with NorthMES props, never re-exports of UI SDK parts.

In "Decision drivers", "No runtime style injection under `style-src 'self'`" is replaced by "No style that `style-src 'self'` blocks", and the decision's sentence on Base UI's `CSPProvider` no longer applies.

The router, Apollo Client, codegen, TanStack Table v9 and TanStack Virtual, react-hook-form behind `useZodForm`, the React Compiler, lucide icons, self-hosted fonts and the design tokens stand as ADR 0020 decides. UI SDK has no data table, no charts and no form state, so those choices are not replaced.

### The component base

* Each primitive keeps its file name, export names and the props screens pass today, so a swap changes no screen file. A primitive whose props must change says so in its pull request and changes its callers in the same pull request.
* UI SDK's optional `@ui-sdk/core/web.css` is not used; the look comes from the tokens. The cascade layers in `apps/web/src/styles/app.css` are `@layer ui-sdk;` before `@import "tailwindcss";`, as UI SDK's styling guide sets them, so Tailwind utilities win over UI SDK's base rules.
* The NorthMES components in `ui/components/` (`PageFrame`, `DataTable`, `FormSection`, `TextField`, `FilterMenu` and the rest) keep their APIs and move onto the UI SDK primitives as the primitives they use change. New components and views are built on UI SDK parts through the primitives.
* Form fields stay controlled by react-hook-form through `useZodForm`; UI SDK's native `FormData` handling is not used, because `useCommandForm` binds a form to a command mutation ([ADR 0017][adr-0017]).
* The `ui-sdk` skill from `vercel-labs/ui` is pinned in `skills-lock.json` with its license in `.claude/skills/THIRD_PARTY_LICENSE.md`, and the web-module skill names UI SDK in place of the shadcn CLI.

### Content security policy

* UI SDK adds its base CSS when a component mounts. The app sets no nonce, so UI SDK adds it as a constructed style sheet, which `style-src 'self'` does not block; the page sends no server-rendered HTML with `style` attributes, so `style-src-attr` stays unset. The policy header does not change.
* If a UI SDK release injects a `<style>` element or needs `'unsafe-inline'`, that release is not taken, and the maintainer decides between a pinned version and a patch, as ADR 0020 does for sonner.

### Plugins

* The import map of ADR 0075 does not share `@ui-sdk/*`. A plugin reaches components only through `@northmes/ui` once that package is shared, so a breaking UI SDK change stays inside the host build.
* A UI SDK major upgrade that changes the look or behaviour of a `@northmes/ui` export follows the NorthMES version rules of [ADR 0038][adr-0038].

### Migration order

1. A pull request that brings `@ui-sdk/react` and `@ui-sdk/core` at a version older than Renovate's `minimumReleaseAge` of 14 days, as AGENTS.md requires, with the CSP test of Confirmation and the jsdom stubs UI SDK's testing guide names (`showPopover`, `hidePopover`, `Element.prototype.getAnimations`).
2. One pull request per primitive, simplest first: separator, label, badge, skeleton, button, input, textarea, checkbox, radio group, tabs, collapsible, tooltip, avatar, popover, dialog, alert dialog, sheet, dropdown menu, select, combobox, breadcrumb, sidebar, then the remaining shadcn files (`alert`, `card`, `empty`, `field`, `input-group`, `native-select`, `table`). Each one runs the end-to-end specs that reach it, and its Argos changes are approved as the new baseline.
3. A pull request that removes `@base-ui/react`, the shadcn CLI and `apps/web/components.json`, and moves the Biome rule of Confirmation to its final form.
4. A design session republishes the NorthMES design system's component styles ([ADR 0079][adr-0079]).

### Consequences

* Good, because every page, component and view is built on one base that people and coding agents compose in the repository.
* Good, because the swap stays behind the primitives' exports, so screens, the end-to-end specs (which select by role and accessible name) and plugins do not change.
* Good, because UI SDK's agent bridge and WebMCP support sit next to the module contract for WebMCP of [ADR 0073][adr-0073], which a later ADR can build on.
* Bad, because UI SDK is in beta and its APIs may change; every upgrade is read against the primitives, and a breaking one costs a pass over `ui/primitives/`.
* Bad, because UI SDK adds CSS at run time, which ADR 0020 had ruled out; the CSP test guards it.
* Bad, because each primitive pull request carries a wide Argos diff that the maintainer reviews.
* Bad, because shadcn's ready-made components and its training material for agents no longer apply; the `ui-sdk` skill takes their place.
* Neutral, because the design tokens and their contrast tests do not change.

### Confirmation

* CSP test in the end-to-end specs: with the backend's real `content-security-policy` header, opening each overlay primitive (dialog, alert dialog, sheet, popover, tooltip, dropdown menu, select, combobox) records zero `securitypolicyviolation` events.
* `checkA11y` ([ADR 0021][adr-0021]) passes on every page state the specs reach, after each primitive pull request.
* Biome `noRestrictedImports`: `@ui-sdk/*`, `@base-ui/*`, `radix-ui` and `@radix-ui/*` imports fail outside `apps/web/src/ui/`, and after step 3 of the migration `@base-ui/*` fails everywhere.
* `test/meta/forbidden-deps.test.ts` (proposed name, from ADR 0020) also fails when `@base-ui/react` appears in a workspace `package.json` after step 3.
* The token contrast test of ADR 0020 keeps passing unchanged.

## Pros and cons of the options

### UI SDK as the only component base, moved to one primitive per pull request

* Good, because each pull request is small, merges on its own and has a reviewable Argos diff.
* Good, because a primitive that does not work on UI SDK is found alone and can wait without blocking the rest.
* Bad, because for some weeks the app mixes Base UI and UI SDK primitives, and both ship in the bundle.

### UI SDK as the only component base, moved in one rewrite pull request

* Good, because the app never mixes two bases.
* Bad, because one pull request changes every screenshot at once, so the Argos review cannot tell an intended change from a regression.
* Bad, because it breaks AGENTS.md's rule that a pull request is cut small enough to merge on its own.

### Keep shadcn on Base UI

* Good, because Base UI 1.8 is stable and runs without adding CSS at run time.
* Bad, because it is not the base Krister chose for building NorthMES's components and views.

## More information

* UI SDK: [ui-sdk.dev](https://ui-sdk.dev/), [installation](https://ui-sdk.dev/docs/react/installation), [styling and animation](https://ui-sdk.dev/docs/react/styling-and-animation), [forms](https://ui-sdk.dev/docs/react/forms), [testing](https://ui-sdk.dev/docs/core/testing), [repository and license](https://github.com/vercel-labs/ui).
* Related: [ADR 0020][adr-0020], [ADR 0021][adr-0021], [ADR 0038][adr-0038], [ADR 0073][adr-0073], [ADR 0075][adr-0075], [ADR 0077](0077-visual-regression-snapshots-with-argos-from-the-playwright-specs.md), [ADR 0079][adr-0079], and [06 web and UX](../plan/06-web-and-ux.md).
* When this ADR is accepted, plan document 06 and the web-module skill are updated to name UI SDK where they name shadcn and Base UI.
* Revisit when UI SDK leaves beta, or if a UI SDK release cannot run under `style-src 'self'`.

[adr-0017]: 0017-zod-contracts-as-the-single-source-for-inputs.md
[adr-0020]: 0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md
[adr-0021]: 0021-accessibility-target-wcag-2-2-aa.md
[adr-0038]: 0038-versions-and-releases-lockstep-0-x-release-please-api-reports.md
[adr-0073]: 0073-one-module-contract-for-rest-webmcp-and-later-mcp-with-oauth-clients-and-tokens.md
[adr-0075]: 0075-plugin-installs-from-signed-archives-into-a-plugin-volume-with-plugin-screens-loaded-at-run-time.md
[adr-0079]: 0079-design-pages-as-artifacts-on-the-northmes-design-system-with-the-approved-source-in-the-repository.md
