---
status: "accepted"
date: 2026-12-02
decision-makers: Krister Johansson
consulted: Krister Johansson (tried UI SDK and chose it for every page, 2026-12-02)
informed: NorthMES contributors and coding agents
release: "1"
needs-confirmation: "pilot IT (the raised browser floor: Chrome and Edge 114, Safari 17)"
---

# UI SDK as the component base of the web app, in place of shadcn on Base UI

> [ADR 0095](0095-current-head-approval-for-every-agent-pull-request.md) keeps primitives protected until pilot IT confirms the browser floor. After the maintainer reviews removal of that protection, use the ordinary approval policy and review Argos changes on each swap.

## Context and problem statement

[ADR 0020][adr-0020] chose shadcn 4 on Base UI (`@base-ui/react` 1.8.0) as the component base of the web app. On `main` at d55e39a, `apps/web/src/ui/primitives/` holds 29 shadcn primitives, 19 of which import Base UI; nothing else in `apps/web/src` imports it. The NorthMES components in `apps/web/src/ui/components/` build on the primitives. 127 files in `apps/web/src/modules/` and 20 in `shell/`, `auth/`, `boot/`, `plugins/` and `modules.ts` import the kit, and 37 files pass Base UI's `render` composition prop 68 times.

UI SDK is Vercel's library of unstyled component behaviours for agents and people to build components from, published as `@ui-sdk/react` and `@ui-sdk/core` under Apache-2.0 and announced on 2026-11-12 as a beta. On 2026-12-02 Krister Johansson tried it and decided that the web app moves to it on every page, replacing the shadcn primitives and the components built on them, so that people and coding agents build NorthMES's components and views on one base.

This ADR decides the component base of `apps/web`, `@northmes/ui` and every module's web part, how UI SDK meets the content security policy and the browser floor, and how the app moves over. It changes parts of ADR 0019, ADR 0020 and ADR 0055 and leaves the rest of them standing.

## Decision drivers

* Krister's decision of 2026-12-02: UI SDK on every page, replacing everything built on shadcn and Base UI.
* One component base that coding agents can extend: UI SDK ships an agent skill, and its parts are composed in the repository's own code.
* The page runs under `style-src 'self'` (`apps/backend/src/web/shell.controller.ts`), and the app targets WCAG 2.2 AA ([ADR 0021][adr-0021]).
* Plugins build against the shared web packages ([ADR 0075][adr-0075]); a breaking change in the component base must not reach them unannounced.
* Every pull request is small enough to merge on its own, and every page keeps working between pull requests.
* The tokens in `apps/web/src/styles/tokens.css` and the approved design pages stay the reference for every colour and layout ([ADR 0079][adr-0079]).

## Considered options

* UI SDK as the only component base, moved one primitive per pull request
* UI SDK as the only component base, moved in one rewrite pull request
* UI SDK for new components only, until it leaves beta
* Keep shadcn on Base UI

## Decision outcome

Chosen option: "UI SDK as the only component base, moved one primitive per pull request", because it gives every page the base Krister chose while each step stays small, reviewable in Argos and reversible, and no page breaks in between.

### Changes to ADR 0020

* In "Decision drivers", "No runtime style injection under `style-src 'self'`" becomes "No style that `style-src 'self'` blocks".
* In "Decision outcome", the chosen option "shadcn 4 on Base UI" becomes "UI SDK under NorthMES primitives", and the sentence that Base UI waits for the maintainer's confirmation no longer applies.
* In "Components and forms", the first two points are replaced by these:
    * `@ui-sdk/react` with `@ui-sdk/core` is the one component base of the web app. The primitives in `apps/web/src/ui/primitives/` are NorthMES's own files built on UI SDK parts and styled with Tailwind 4 and the tokens. `@northmes/ui` is still the package that `packages/ui` becomes, as ADR 0075 plans. The shadcn CLI and `apps/web/components.json` are removed once the last shadcn primitive is gone.
    * Module, shell and plugin code never imports `@ui-sdk/*`, `@base-ui/*` or Radix directly, and neither do `ui/components`. Components, forms, tables, toasts and virtualization come through `@northmes/ui` exports, which are NorthMES components with NorthMES props, never re-exports of UI SDK parts.
* In "Consequences", "no library injects styles at run time, so the strict CSP holds without hashes or nonces" becomes: UI SDK adds its CSS as constructed style sheets, so the strict CSP holds without hashes or nonces. "The primitive base becomes part of the plugin runtime contract" becomes: the `@northmes/ui` exports become part of the plugin runtime contract, and the primitive base under them does not.
* In "Confirmation", the Biome rule and the CSP fixture are replaced by the ones of this ADR's Confirmation.

The router, Apollo Client, codegen, TanStack Table v9 and TanStack Virtual, react-hook-form behind `useZodForm`, the React Compiler, lucide icons, self-hosted fonts, the sonner patch and the design tokens stand as ADR 0020 decides. UI SDK has no data table, no charts and no form state, so those choices are not replaced.

### Changes to ADR 0019

UI SDK opens popups through the Popover API (`showPopover`, `hidePopover`), which needs Chrome and Edge 114, Firefox 125 and Safari 17. The browser floor of ADR 0019 becomes Chrome and Edge 114, Firefox 128 and Safari 17, and `/assets/browser-check.js` also checks that `HTMLElement.prototype.showPopover` exists. Pilot IT confirms these versions on the station and planner PCs before the first primitive pull request merges.

### Changes to ADR 0055

Under the scope rule, "An item enters release 1 only by the maintainer's decision, recorded in this ADR's ledger table". Krister Johansson asked for the move to UI SDK on 2026-12-02 and confirmed it for release 1 the same day, so it joins the ledger of ADR 0055 as the row "The move to UI SDK (ADR 0094)". No source gives a figure for it, so it is not estimated until its issues exist.

### The component base

* Each primitive keeps its file name, export names and the props its callers pass, so a swap changes no file outside `ui/`. Props are typed as NorthMES types in each primitive, not as Base UI's `X.Props`.
* The `render` composition prop keeps Base UI's meaning (render this element with the primitive's props merged in) through a NorthMES `useRender` and `mergeProps` in `apps/web/src/ui/lib/use-render.ts`, built in the first pull request that needs them. `badge.tsx`, `breadcrumb.tsx` and `sidebar.tsx`, which import only `useRender` and `mergeProps` from Base UI, move onto it.
* The 10 primitives that import no Base UI (`alert`, `card`, `empty`, `field`, `input-group`, `label`, `native-select`, `skeleton`, `table`, `textarea`) stay NorthMES files of plain elements and Tailwind classes; they change only where a UI SDK part does the job better, such as `field` on UI SDK's Field.
* UI SDK's optional `@ui-sdk/core/web.css` is not used; the look comes from the tokens. `apps/web/src/styles/app.css` declares `@layer ui-sdk;` before its `@import "tailwindcss" source(none);` line, so Tailwind utilities win over UI SDK's base rules. The `data-open` and `data-closed` variants that `shadcn/tailwind.css` supplies today map to the state attributes UI SDK parts set (`data-open`, `data-disabled` and the rest); the pull request that removes `shadcn/tailwind.css` and `tw-animate-css` adds any variant still in use.
* Each swap aims at no visual change: the approved design pages stay the reference, and an Argos change that the pull request does not name and justify is a regression.
* Form fields stay controlled by react-hook-form through `useZodForm`; UI SDK's native `FormData` handling is not used, because `useCommandForm` binds a form to a command mutation.
* UI SDK's agent bridge (`createAgent`) and its WebMCP registration are not used. Agent tools reach NorthMES only through the module contract of [ADR 0073][adr-0073]; a later ADR decides whether UI SDK's agent features join it.
* The `ui-sdk` skill from `vercel-labs/ui` is pinned in `skills-lock.json` only after the skill review of [ADR 0063][adr-0063] passes, with its license in `.claude/skills/THIRD_PARTY_LICENSE.md`. The web-module skill then names UI SDK in place of the shadcn CLI.

### Content security policy

* UI SDK adds its base CSS when a component mounts. The page carries an empty csp-nonce meta tag (`<meta property="csp-nonce" />` in `apps/web/index.html`), so UI SDK adds it as a constructed style sheet, which `style-src 'self'` does not govern; without the tag UI SDK would append a `<style>` element, which the policy blocks; the app sends no server-rendered HTML with `style` attributes, so `style-src-attr` stays unset. The policy header does not change.
* If a UI SDK release injects a `<style>` element or needs `'unsafe-inline'`, that release is not taken, and the maintainer decides between a pinned version and a patch, as ADR 0020 does for sonner. The CSP spec of Confirmation catches that fallback; it cannot see the constructed sheets, which no policy reports.

### Plugins

* The import map of ADR 0075 does not share `@ui-sdk/*`. A plugin reaches components only through `@northmes/ui` once that package is shared, so a UI SDK change stays inside the host build unless it changes a `@northmes/ui` export.
* While UI SDK is in beta, any UI SDK upgrade that changes the look or behaviour of a `@northmes/ui` export is a breaking change under [ADR 0038][adr-0038], with `!` in the pull request title. A Renovate package rule groups `@ui-sdk/react` and `@ui-sdk/core` so they always move together.

### Migration order

1. A pull request that brings `@ui-sdk/react` and `@ui-sdk/core` alone, at a version published at least 14 days earlier, Renovate's `minimumReleaseAge`, as AGENTS.md requires. It adds both to the E04-S01 dependency list in `test/meta/tooling.test.ts` and the Renovate group rule.
2. A pull request with the `.github/risk-paths` entry of step 3, the CSP spec, the browser floor change of ADR 0019, the Biome rule of Confirmation and any Popover API or `getAnimations` stubs that `apps/web/test/setup.ts` needs under happy-dom.
3. One pull request per primitive, in this order: separator, avatar, checkbox, radio group, tabs, collapsible, button, input, badge, breadcrumb, tooltip, popover, then the overlays from the inside out: dropdown menu, select and combobox before dialog, alert dialog and sheet, then sidebar. An overlay that opens inside another one moves before or with its container, so a Base UI popup never opens inside a UI SDK dialog. Each pull request runs the end-to-end specs that reach the primitive and waits for the maintainer's Argos approval: the Argos check is not required ([ADR 0077](0077-visual-regression-snapshots-with-argos-from-the-playwright-specs.md)), so step 2 adds `apps/web/src/ui/primitives/` to `.github/risk-paths`, which makes each primitive pull request high tier ([ADR 0086][adr-0086]).
4. A pull request that removes `@base-ui/react`, `shadcn`, `apps/web/components.json`, `apps/web/test/components-json.test.ts`, the `shadcn/tailwind.css` and `tw-animate-css` imports in `app.css`, and the two packages from the E04-S01 list, and moves the Biome rule to its final form. It changes `test/meta/tooling.test.ts`, a risk path, so it waits for the maintainer.
5. The texts that still name shadcn or Base UI as the base change with the pull request that makes them wrong: `.coderabbit.yaml` (the `apps/web/src/**` and `packages/ui/**` instructions), `docs/agents/coderabbit.md`, the web-module skill, and plan documents 06, 14 and 16.
6. A design session republishes the NorthMES design system's component styles ([ADR 0079][adr-0079]).

### Consequences

* Good, because every page, component and view is built on one base that people and coding agents compose in the repository.
* Good, because the swap stays behind the primitives' exports, so screens, the end-to-end specs (which select by role and accessible name) and plugins do not change.
* Bad, because UI SDK is in beta and its APIs may change; every upgrade is read against the primitives, and a breaking one costs a pass over `ui/primitives/`.
* Bad, because UI SDK adds CSS at run time, which ADR 0020 had ruled out; it relies on constructed style sheets staying outside CSP.
* Bad, because the browser floor rises to Chrome and Edge 114 and Safari 17, so an older planner or station PC sees the browser check page.
* Bad, because about 20 primitive pull requests each wait for the maintainer's Argos review.
* Bad, because shadcn's ready-made components and its training material for agents no longer apply; the `ui-sdk` skill takes their place once it passes review.
* Neutral, because the design tokens and their contrast tests do not change.

### Confirmation

* `e2e/csp.spec.ts`, "opening each overlay records no securitypolicyviolation under the backend's header": it opens its own browser context without the Argos header rewrite of `e2e/snapshot.ts`, opens dialog, alert dialog, sheet, popover, tooltip, dropdown menu, select and combobox, and counts zero `securitypolicyviolation` events.
* `checkA11y` ([ADR 0021][adr-0021]) passes on every page state the specs reach, after each primitive pull request.
* Biome `noRestrictedImports`: `@ui-sdk/*`, `@base-ui/*`, `radix-ui` and `@radix-ui/*` imports fail everywhere outside `apps/web/src/ui/primitives/` and `apps/web/src/ui/lib/use-render.ts`, and after step 4 `@base-ui/*` fails everywhere.
* `test/meta/tooling.test.ts` lists `@ui-sdk/react` and `@ui-sdk/core` as `apps/web` dependencies, and after step 4 no longer lists `@base-ui/react` or `shadcn`.
* A unit test of `/assets/browser-check.js` shows the browser check page when `HTMLElement.prototype.showPopover` is missing.
* `apps/web/test/styles/tokens.contrast.test.ts` keeps passing unchanged.

## Pros and cons of the options

### UI SDK as the only component base, moved one primitive per pull request

* Good, because each pull request is small, merges on its own and has a reviewable Argos diff.
* Good, because a primitive that does not work on UI SDK is found alone and can wait without blocking the rest.
* Bad, because for some weeks the app mixes Base UI and UI SDK primitives, and both ship in the bundle.

### UI SDK as the only component base, moved in one rewrite pull request

* Good, because the app never mixes two bases.
* Bad, because one pull request changes every screenshot at once, so the Argos review cannot tell an intended change from a regression.
* Bad, because it breaks AGENTS.md's rule that a pull request is cut small enough to merge on its own.

### UI SDK for new components only, until it leaves beta

* Good, because the existing pages keep a stable base while UI SDK's APIs may still change.
* Bad, because two bases live side by side with no end date, against Krister's decision to replace everything.

### Keep shadcn on Base UI

* Good, because Base UI 1.8 is stable and needs no Popover API.
* Bad, because it does not give people and agents the base Krister chose for NorthMES's components and views.

## More information

* UI SDK: [ui-sdk.dev](https://ui-sdk.dev/), [installation](https://ui-sdk.dev/docs/react/installation), [styling and animation](https://ui-sdk.dev/docs/react/styling-and-animation), [popups](https://ui-sdk.dev/docs/react/popups), [forms](https://ui-sdk.dev/docs/react/forms), [testing](https://ui-sdk.dev/docs/core/testing), [repository and license](https://github.com/vercel-labs/ui). No version is tagged on 2026-12-02; step 1 names the version it takes.
* Related: [ADR 0019][adr-0019], [ADR 0020][adr-0020], [ADR 0021][adr-0021], [ADR 0038][adr-0038], [ADR 0055][adr-0055], [ADR 0063][adr-0063], [ADR 0073][adr-0073], [ADR 0075][adr-0075], [ADR 0077](0077-visual-regression-snapshots-with-argos-from-the-playwright-specs.md), [ADR 0079][adr-0079], [ADR 0086][adr-0086], and [06 web and UX](../plan/06-web-and-ux.md).
* Krister Johansson answered M-108 to M-110 in [16 open questions](../plan/16-open-questions.md) on 2026-12-02; IT-21 waits for pilot IT.
* Revisit when UI SDK leaves beta, or if a UI SDK release cannot run under `style-src 'self'`.

[adr-0019]: 0019-web-shell-with-react-module-federation-remotes.md
[adr-0020]: 0020-frontend-libraries-tanstack-router-apollo-client-4-shadcn-ui-and-forms.md
[adr-0021]: 0021-accessibility-target-wcag-2-2-aa.md
[adr-0038]: 0038-versions-and-releases-lockstep-0-x-release-please-api-reports.md
[adr-0055]: 0055-release-1-scope-under-option-b-and-the-scope-rule.md
[adr-0063]: 0063-agent-skills-from-library-authors-pinned-in-the-repository.md
[adr-0073]: 0073-one-module-contract-for-rest-webmcp-and-later-mcp-with-oauth-clients-and-tokens.md
[adr-0075]: 0075-plugin-installs-from-signed-archives-into-a-plugin-volume-with-plugin-screens-loaded-at-run-time.md
[adr-0079]: 0079-design-pages-as-artifacts-on-the-northmes-design-system-with-the-approved-source-in-the-repository.md
[adr-0086]: 0086-risk-tiered-review-and-merge-of-agent-pull-requests.md
