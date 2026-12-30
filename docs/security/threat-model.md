# Threat model

This is NorthMES's threat model for release 1 and the pilot: what an attacker would want, where trust changes, the threats at each boundary and the controls that meet them. It follows the zones and conduits of IEC 62443-3-2 and a STRIDE pass per conduit (spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege). [ADR 0076](../adr/0076-secure-development-lifecycle-with-a-security-note-per-change-a-controls-index-and-an-internal-audit-each-release.md) rule 4 keeps it current: a new surface, trust boundary or integration adds its row here in the same pull request.

A control's status uses the words of the [controls index](README.md#controls-index): **built**, **decided**, **gap** or **accepted**. A threat that stays after its controls is a residual risk; the accepted ones, with an owner and a review date, are in the [risk register](risks.md). The broader project risks are in [plan 17](../plan/17-risks.md).

Checked against `main` at fe15e3d on 2026-10-15. The rows for agent sessions and code owner review were checked against `main` at 17df3ff8 and the live `main` ruleset on 2026-10-20, and the agent session rows again on 2026-10-29 when the read block was lifted (ADR 0084 rule 2).

## The system in one picture

One installation serves one customer ([ADR 0072](../adr/0072-one-installation-per-customer-and-hosting-partners-run-many-with-a-customer-folder-northmes-apply-and-the-health-endpoints.md)). It runs on one host with Docker Compose ([ADR 0044](../adr/0044-on-prem-deployment-with-docker-compose-and-mandatory-tls.md)): Caddy terminates TLS, one NorthMES server process serves the API and the static web app, and Postgres holds every record. Plugins run inside that process and in the page.

```text
 Plant network (users' browsers, operator stations, the ERP host)
        │ HTTPS 443                                     ▲ ERP export files / API (later)
 ───────┼──────────────────── Zone boundary: the host ──┼──────────────────────────────
        ▼                                               │
   ┌─────────┐   HTTP on the Compose network   ┌────────┴─────────────────────────┐
   │  Caddy  │ ──────────────────────────────▶ │ app: NorthMES server             │
   └─────────┘                                 │  web shell, /graphql, /api/*,    │
                                               │  graphql-ws, CLI, plugins        │
   Host operator ── docker compose run ──────▶ │  (all in one process)            │
                                               └────────┬─────────────────────────┘
                                                        │ SQL as nm_app / nm_auth
                                               ┌────────▼─────────┐
                                               │ Postgres (db)    │  or the customer's own
                                               └──────────────────┘  Postgres (#567)

 Supply chain: GitHub (source, CI, releases) → ghcr.io image → the host; npm → plugin volume
```

## Assets

| Asset | Why it matters | Where it lives |
|---|---|---|
| Production records: orders, articles, plans, reported quantities | The customer's production; wrong data stops or misguides the plant | Postgres, per company and plant under row-level security |
| Personal data: users' names, emails, sign-in history | GDPR | Postgres `auth` schema |
| Credentials: password hashes, sessions, JWT signing keys | Whoever holds them acts as a user | Postgres `auth` schema; the session token in the tab's `sessionStorage` |
| Installation secrets: database role passwords, the auth secret, later the installation key | Whoever holds them reads or forges everything | `secrets/` on the host, mounted as Compose secrets (ADR 0047, ADR 0060) |
| Permissions and role assignments | Decide who may do what | Postgres `core` tables |
| The audit trail and security events (decided, [#443](https://github.com/northMES/northmes/issues/443)) | Show who changed what, for the customer and an auditor | Postgres `audit` schema |
| The code that runs: the image, the plugins, the web bundle | A changed artifact runs with full rights | ghcr.io, the host, the plugin volume |
| The maintainer's credentials on the development workstation: GitHub tokens, SSH keys, registry tokens | Whoever holds them pushes, publishes or acts as the maintainer in this and other organizations | `~/.ssh`, `~/.config/gh`, `~/.npmrc` and the macOS keychain on the maintainer's machine |
| Availability of the plant's planning | Planners and operators wait when it is down | The whole stack |

## Zones and conduits

| Zone | What is in it | Trust |
|---|---|---|
| Z1 Plant network | Users' browsers, operator stations, the ERP host, other intranet apps | Untrusted: any device on the network can send requests |
| Z2 Host | Caddy, the NorthMES server with its plugins, the host operator's shell, `secrets/` | Trusted; the host operator is pilot IT |
| Z3 Database | Postgres, its volume and backups | Trusted; reached only from Z2 with role passwords |
| Z4 Build and supply chain | GitHub, CI runners, ghcr.io, the npm registry, Argos | Trusted for what it signs and pins; a third party for the rest |
| Z5 Development workstation | The maintainer's machine, where Claude Code sessions and workflows build NorthMES, often unattended | Partly trusted: sessions act on untrusted input (public issues, pull request comments, web pages, packages), so they run inside the Claude Code sandbox (ADR 0084) |

| Conduit | From, to | Protocol |
|---|---|---|
| C1 | Browser (Z1) to Caddy and the server (Z2) | HTTPS; HTTP and WebSocket behind Caddy |
| C2 | Server (Z2) to Postgres (Z3) | Postgres wire protocol on the Compose network, or to the customer's own server |
| C3 | Host operator to the server and database (Z2, Z3) | `docker compose run`, the CLI |
| C4 | Plugins into the server and the page (Z4 to Z2 and Z1) | npm into the plugin volume; ES modules in the page |
| C5 | ERP and other systems (Z1) to the server (Z2) | Files or an API (later) |
| C6 | Source to the running image (Z4 to Z2) | GitHub Actions, ghcr.io, `docker compose pull` |
| C7 | CI to third-party services (Z4) | Argos upload, Scorecard |
| C8 | Agent sessions (Z5) to the repository and GitHub (Z4) | git over HTTPS and the GitHub API with the agent machine user's token; Docker on the workstation for Testcontainers |

## Surfaces

Each entry point, the conduit it sits on and the credential it accepts. A surface marked later is decided but not built; its threats are listed now so its pull request starts from them.

| Surface | Status | Conduit | Credential |
|---|---|---|---|
| `planningDeadlineRule` | built | C1 | `planning.productionOrder:read` at the request plant exposes the effective deadline rule and its source. Settings outside `planningTimelineSettings` and overridden company values require `planning.settings:manage`. |
| Web app: the shell and its static files | built | C1 | none to load; a strict CSP |
| GraphQL over HTTP, `/graphql` | built | C1 | a five-minute EdDSA JWT as a bearer token (ADR 0070) |
| `planningTimelineSettings` | built | C1 | Order readers see only the effective timeline fields at the request plant, including the block and hover field IDs. The lists contain no order values. A field allowlist excludes unused factors, other settings, override history and company values superseded at the plant. |
| Planning board change reads | built | C1 | Each request checks `planning.productionOrder:read`. Plant-scoped cursor lookup and row-level security prevent reading another plant's changes. Responses contain job IDs or a reload signal and hide global event positions. |
| Plant Gantt and planning board | built | C1 | Keep draft sessions separate by authenticated client and plant. Skip article and machine assignment fields without the corresponding permissions. Pause changes when the change feed disconnects. Transfer requests include the observed reservation and holder IDs so the server can reject stale requests. |
| `planningGanttAssignments` | built | C1 | Require order, routing and equipment read permissions before looking up assignments. Restrict results to operations on the requested plant orders and machines at that plant. Refuse batches over the declared limit. |
| `planningGanttTools` | built | C1 | Require order, article, routing and tool read permissions. Limit choices to active tool assignments on the requested plant orders. Check changes to the selection and revalidate eligibility at Save. |
| Company and plant tool register | built | C1 | `core.tool:read` and row-level security restrict list and detail queries to visible scopes. Writes require the action permission at the tool's scope. Version checks prevent stale edits and archive requests. Archived tools retain their codes. |
| `Article.nameTranslation` | built | C1 | Resolve only translations on the article already visible to the caller. Validate the language tag and return at most one translation per selection. |
| Routing register and exact article lookup | built | C1 | `core.routing:read` and `core.article:read` protect article names and operation counts. Row-level security and the active article assignment filter apply before paging and counting, including lookup by code. |
| Company warehouses | built | C1 | Check `core.warehouse:read` at the requested scope. Row-level security requires both company and mapped plant for counts, lookups and command targets. Writes require company permission, and the handler checks the destination plant against the request and its grants. A composite foreign key prevents cross-company mappings. The locked version check prevents a stale edit from moving a warehouse back. |
| Machine assignments by routing | built | C1 | `core.routing:read` and `core.equipment:read` protect machine names and rates. The assigned article filter, plant scope and active machine view exclude sibling plants and archived machines. |
| Tool assignments by routing | built | C1 | Require routing, article and tool read permissions. Limit assignments to the request plant and its active articles. Company routing management gates changes. Version checks and permanent assignment IDs prevent a delayed edit from changing a replacement. |
| `planningBoard` | built | C1 | `planning.productionOrder:read`, row-level security and the request plant restrict machine filters. Limits on elapsed time, machine IDs and returned jobs bound each chunk. |
| `planningOrderLateDetails` | built | C1 | Check order read access at the request plant and read one order through row-level security. Limit jobs, machines and calendar days, and charge each selection to the request budget to bound repeated analysis. |
| `planningWorkloadClock` | built | C1 | Require the same three plant permissions as `planningWorkload`. Read only the request plant's clock through its unique default calendar and row-level security to prevent cross-plant reads and unbounded pattern expansion. |
| `planningWorkload` | built | C1 | Require production order, equipment and calendar read permissions at the request plant. Reject a different plant ID and read through row-level security. Charge each selection for 5,000 rows and bound the range, machines, placements, bucket pairs and calendar expansion. |
| `planningGanttJobs` | built | C1 | Require `planning.productionOrder:read` at the request plant. Row-level security isolates job summaries. Charge the requested job limit before execution and refuse a batch above that limit. Accept at most 100 order IDs and 5,000 jobs. |
| `planningGanttRows` | built | C1 | The order page and the batched job lookup check `planning.productionOrder:read` at the request plant. The job limit prevents a page of large orders from returning an unbounded result. |
| `planningUnplacedJobOrders` and `JobOrder.productionOrder` | built | C1 | The server checks `planning.productionOrder:read` and restricts both jobs and parent orders to the request plant. The article resolver checks `core.article:read` separately. Cursor limits bound each page. |
| `planningCreateProductionOrder` | built | C1 | The server checks create and read permissions at the request plant and requires an assigned article with a routing. The plant revision lock serializes number reservations. Release validators still run through the separate release command. |
| Machines for a routing operation | built | C1 | Routing and equipment read permissions limit access to the plant's machines. `core.routing:assignEquipment`, plant-scoped keys and row-level security prevent a plant from assigning a sibling plant's machine. |
| Company data language over GraphQL | built | C1 | Company members read only the tag on `coreCompanies`. To prevent plant or cross-company edits, the editor checks the named company root, the request plant and `core.settings:manage` at that root. The command validates the language tag and version and records the actor and reason in scoped settings history. |
| `corePresentationSettings` and `coreSavePresentationSettings` | built | C1 | `core.settings:manage` at the selected scope and row-level security prevent unauthorized reads and changes. Closed format choices exclude plant clock changes. A version check prevents lost edits. Each change records the actor, reason and revision. |
| `GET /api/v1/web/modules` | built | C1 | The web JWT must grant access to the requested plant. Unknown and inaccessible plants both return 403. The response exposes effective formats and the plant clock without override history. `no-store` prevents reuse after sign-out. |
| Planning rules, `planningSettings` and `planningSaveSettings` | built | C1 | the web JWT and `planning.settings:manage` at the plant, also at its company for company writes. The server derives both scopes to prevent cross-company writes. Row-level security limits the append-only change history. A trigger checks dependent plants of the same company under the revision lock and returns no plant names or settings. |
| `planningSetProductionOrderDeadline` | built | C1 | `planning.productionOrder:update` at the order's plant and row-level security prevent unauthorized changes. The command checks the locked order version to prevent lost edits. Clearing a deadline requires an explicit request. |
| `planningOrderLinks`, `ProductionOrder.parentOrderId` and `ProductionOrder.parentOrder` | built | C1 | Require `planning.productionOrder:read` at the request plant, including on mutation responses. Limit parent searches, descendant checks and child counts to that plant. Hidden or missing orders yield no matches. Limit search length and return at most 100 orders per page. |
| `planningLinkChildProductionOrder` | built | C1 | Order read and update permissions, row-level security and a same-plant foreign key prevent unauthorized links. A plant lock serializes ancestry checks to prevent concurrent cycles. The child version prevents stale edits. |
| Routing operations over GraphQL | built | C1 | Plant assignment and `core.routing:read` limit reads. Company `core.routing:manage` prevents a plant administrator changing rates for other plants. Version checks prevent lost edits. |
| Customers under Master data and the customer GraphQL fields | built | C1 | `core.customer:read` at the request plant and row-level security restrict number and id lookups to its company. Company settings require read permission at the named company to list customers. The server checks the target company on create and requires company permissions for every write. Version checks prevent lost edits. Only number and name are editable. |
| Plant calendars, shift patterns and machine overrides | built | C1 | The API checks `core.calendar:read` for patterns and time zones, `core.calendar:manage` for version writes and `core.equipment:update` for machine overrides. Each time zone selection costs 1,000 units to limit repeated catalogue scans. Plant-scoped keys and row-level security prevent cross-plant assignments. The local midnight freeze protects past schedules. |
| Calendar closures and overtime | built | C1 | Calendar read permission gates exception details and board notifications. Calendar management permission gates changes. Plant-scoped keys and row-level security prevent assignments across plants. Missing machines cannot turn a machine exception into a plant-wide change. |
| Job search by article number or name | built | C1 | A reader could guess article text from matching jobs, totals or filter counts. Core checks `core.article:read` at the request plant before supplying search fields. Only active articles in its company assigned to that plant or to all plants can match. Without access, only job and production order numbers and operation names can match. |
| Released operations, `planningJobOrders` and `planningJobOrderFacets` | built | C1 | `planning.productionOrder:release` controls copying the assigned article's routing. `planning.productionOrder:read` grants access to the release copy. Plant filters and row-level security on both sides of the job view prevent cross-plant reads. Machine and article filters and counts require the corresponding core read permission. Draft counts use only the signed-in planner's moves and require `planning.jobOrder:lock`. |
| Board availability | built | C1 | Calendar and equipment read permissions, the request plant and row-level security restrict machine lookup. Hidden and missing machines give the same error. Limits of 100 machines, 93 days, 10,000 joined pattern rows and 50,000 windows bound expansion and response size. GraphQL charges each expansion and window selection, including aliases and fragments. A repeatable read keeps the revision and windows consistent. |
| Job group order, cursors, `JobOrder.startDayTimeZone` and `JobOrder.groupCount` | built | C1 | To prevent inference of machine codes or plant time through order and counts, every `EQUIPMENT` or `START_DAY` sort requires `core.equipment:read` or `core.calendar:read`, respectively. Only a `START_DAY` sort returns the plant zone. Counts cover only jobs visible under the same plant, filters and private draft as the page. |
| Job and Gantt machine assignments | built | C1 | Require `core.routing:read` and `core.equipment:read` in addition to order read access. Restrict current assignments and rate overrides to plannable machines and assigned articles at the request plant. Order readers can see saved placement rates without access to current overrides. |
| Job table with private moves and splits | built | C1 | `planningJobOrders` reads the saved plan by default. `withMyDraft` requires lock permission and uses the signed-in planner's ID and request plant before filtering, counting and paging. Other planners cannot read proposed split quantities or infer proposed placements from counts or sort order. |
| Private drafts and reservations | built | C1 | Require order read and `planning.jobOrder:lock`. Restrictive owner policies protect moves and splits. Draft versions prevent stale writes. Board events omit names and private changes. Core checks the current holder's or planning writer's plant or company role and excludes blocked accounts, blank names and names containing `@`. The job trigger takes the writer from transaction identity only when planning fields change. Writes without a user clear attribution. |
| Manual job splits | built | C1 | Require schedule permission on Save. Check the reviewed split count against the locked draft version so older clients cannot commit unseen splits. Check source plant, planning version, planned status, operation lock and reservation under the plant lock. Reject reused IDs and quantities that leave either job empty. Subtract exact decimal quantities and insert the unplaced job in one transaction so a collision or schedule refusal cannot lose or duplicate production. |
| Operation hard locks | built | C1 | Require order read and `planning.jobOrder:lock` at the selected plant. Under the plant revision lock, check the operation version and refuse another planner's active reservation. Check the hard lock again at placement so a prior preview cannot bypass it. The column grant leaves released quantities and rates protected. |
| Schedule save | built | C1 | Require `planning.jobOrder:schedule` and draft access. Serialize changes on the plant revision and recheck each job before writing. Bind conflict confirmation to the draft, plan revision, proposed placements and conflicts to prevent reuse after changes. Record the actor and reason in the same transaction. |
| Reservation transfers | built | C1 | Require additional `planning.jobOrder:breakLock`, compare the expected holder and check expiry against database time to prevent unintended transfers. Record the previous holder and reason. |
| Production order reservation history | gap | C1 | Takes and releases publish transactional change events. Transfers also record the actor and reason. Renewals only invalidate board reads. Production order audit rows depend on the command audit infrastructure in [#50](https://github.com/northMES/northmes/issues/50) and History in [#59](https://github.com/northMES/northmes/issues/59). |
| `planningProductionOrder` | built | C1 | Require `planning.productionOrder:read`, validate the ID and restrict the lookup to the request plant under row-level security. Missing and out-of-plant orders both return null. Article access is checked separately. |
| `planningProductionOrderList` | built | C1 | Require `planning.productionOrder:read` before paging. Apply the same plant restriction, row-level security and number search to rows and counts so totals cannot expose another plant's orders. The list kit validates cursors and limits pages to 100 orders. Article reads require `core.article:read`. |
| REST: Better Auth at `/api/auth/*` and `/api/account/password` | built | C1 | the session token (bearer) for auth, the JWT for the rest, and a NorthMES web origin on every POST to auth and password; integration tokens only on the public routes of the next row (ADR 0073) |
| Public REST, `/api/v1/<module>/...`: core's article routes, built from the operation declarations by `toRestRoutes` | built | C1, C5 | an integration token (`nms_int_`) in `Authorization: Bearer`; OAuth access tokens later (ADR 0073); the web's JWT is refused and cookies are never read |
| The installation's OpenAPI document, `GET /api/v1/openapi.json` | built | C1, C5 | the web's JWT or an integration token in `Authorization: Bearer`; an anonymous request gets 401 (ADR 0073) |
| WebSocket: graphql-ws on `/graphql` | built, latent (no Subscription field yet) | C1 | the JWT, checked at subscribe time |
| MCP, `/mcp` | later (ADR 0034, ADR 0073) | C1 | bearer JWT or personal access token |
| CLI: `northmes admin`, `db bootstrap`, `migrate`, and `openapi print`, which reads no database and no secret | built | C3 | shell access to the host and the role passwords in `secrets/` |
| Plugins: server part and screens | built (both from config; screens at `/api/v1/web/plugins/<id>/<version>/`, shared modules at `/shared/`), decided (npm into the plugin volume, ADR 0075) | C4 | none: full trust |
| ERP connector: the Pyramid file import and later write-back | later (ADR 0031, ADR 0032) | C5 | a session for the upload; a system principal for the run |
| Operator station | later (ADR 0033) | C1 | a station key and the operator's badge |
| Database | built | C2, C3 | role passwords: `nm_app`, `nm_auth` at run time, `nm_owner` for migrations only |
| Release and image | built | C6 | GitHub's release workflow; image digests in the release notes |
| Argos visual snapshots | decided (ADR 0077) | C7 | `ARGOS_TOKEN`, a repository secret |
| Agent sessions acting on the repository: Claude Code sessions and workflows that push branches, open pull requests and comment | built (sandbox and a reviewed `env` block in `.claude/settings.json`; bypass mode inside the sandbox for unattended sessions and installs inside it, ADR 0087; `.github/CODEOWNERS`; auto mode in user settings, machine user, code owner review in the ruleset and Docker file sharing, set up on 2026-10-20 under [#737](https://github.com/northMES/northmes/issues/737); ADR 0084) | C8 | the `northmes-agent` machine user's fine-grained token for `northMES/northmes` |
| Replay eval trials: headless sessions that deliver old issues from merged pull requests, and the grading that runs their code | decided (ADR 0085) | C8 | none: no GitHub token; the eval API key reaches Claude Code through `apiKeyHelper` |

## Threats and controls

Each table lists the threats that matter at that conduit, not every STRIDE letter. "Status" is the status of the weakest control in the row.

### C1: browser to server (web app, GraphQL, REST, WebSocket)

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| A plant administrator creates a sibling plant or identifies another company's plant through a slug conflict | E, I | `coreCreatePlant` and `corePlantTimeZones` require `core.plant:create` on a company root without a plant header. The insert policies check the company's write scope. Uniqueness applies to `(company_id, slug)`. Plant links and web requests identify both company and plant, and the server checks access to the matching plant. | built; `company-settings-access.int.test.ts`, `first-plant.spec.ts` |
| Password guessing or credential stuffing against sign-in | S | Better Auth's limiter; a GraphQL rate limit per principal or address; throttling that does not depend on `NODE_ENV`, a trusted proxy and a lockout per account | gap [#476](https://github.com/northMES/northmes/issues/476) |
| A script or outside system signs in with a person's email and password, outside the browser that the throttle, the lockout and the web's sign-in screen assume | S | Password sign-in requires the web app's origin: every POST to `/api/auth/*` and `/api/account/password` needs `NORTHMES_PUBLIC_ORIGIN` or a web origin as its `Origin`, refused with 403 `core.origin_required` without one and `core.origin_forbidden` with another, before Better Auth reads the body; `/api/auth/token` refuses a cross-site GET and needs a session token from such a sign-in. A client that forges an allowed `Origin` still passes, and its attempts meet the throttle and the lockout. Integrations use integration tokens on the public REST API, and OAuth client credentials come later (ADR 0073) | built |
| A stolen session token or JWT is replayed | S | JWTs live 5 minutes with issuer and audience pinned; the principal and the ban are re-read on every request; the session token stays in the tab's `sessionStorage`; an absolute session lifetime and JWTs ended with their session | gap [#479](https://github.com/northMES/northmes/issues/479) |
| A script in the page reads the session token from `sessionStorage` | I, S | A strict CSP with no `unsafe-inline` or `unsafe-eval`, no third-party scripts and no HTML injection sinks; the trade-off is recorded in ADR 0011 | built |
| Another intranet site calls the API as the signed-in user (CSRF, CORS) | S, T | Requests carry a bearer header and no cookies, so a browser sends no ambient credential; the origin rule answers CORS only for `webOrigins`, never with credentials, and refuses other origins with 403 | built |
| A WebSocket upgrade from a foreign origin, or a principal kept after it changes | S, E | The origin rule on the upgrade, a smaller payload limit and the principal re-read per operation | gap [#480](https://github.com/northMES/northmes/issues/480) (latent until a Subscription field exists) |
| A user reads or changes rows of another company, plant or user | I, E | Row-level security with scopes set per transaction from bound values; `nm_app` cannot bypass it; the command bus checks the permission at the row's scope; a permission check on every read | gap [#474](https://github.com/northMES/northmes/issues/474), [#483](https://github.com/northMES/northmes/issues/483) |
| A user grants themselves more rights, or blocks a stronger user | E | No one grants a permission they lack; the last Company admin is protected; block limited to users who hold no more than the actor | gap [#478](https://github.com/northMES/northmes/issues/478) |
| Better Auth's own routes expose colleagues' data or admin actions | I, E | `disabledPaths` for the admin and other plugin routes; only the routes the web uses stay open | gap [#475](https://github.com/northMES/northmes/issues/475) |
| Injection through GraphQL or REST input | T | Zod contracts on every input; Kysely with bound values; `sql.raw` on literals only | built |
| Large or deep queries exhaust the server | D | Size, depth and cost limits on GraphQL; a rate limit per principal or address | built |
| Errors leak internals | I | Masked errors with a code and a correlation id; static file errors hide paths | built |
| Clickjacking, sniffing and other header gaps | T, I | Security headers on every response, `form-action` in the CSP | gap [#480](https://github.com/northMES/northmes/issues/480) |
| A user denies having made a change | R | The audit trail and security events in the command transaction | decided [#443](https://github.com/northMES/northmes/issues/443) |
| Traffic is read or changed on the plant network | I, T | HTTPS through Caddy; the public origin must be HTTPS in production | built (origin check), decided (ADR 0044 hardening) |

### C2: server to database

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| A compromised server process uses more database rights than it needs | E | `nm_app` and `nm_auth` own nothing and have no SUPERUSER, CREATEDB, REPLICATION or BYPASSRLS; `nm_owner` only for migrations | built |
| SQL built from user input | T, I | Kysely with bound values; scopes set with `set_config(..., true)` from bound values | built |
| Database credentials leak through logs or errors | I | Passwords never logged; pool errors without credentials; `DATABASE_URL` may not carry credentials; structured logs with redaction | built, decided [#147](https://github.com/northMES/northmes/issues/147) |
| A weak auth secret lets an attacker forge sessions | S | Secret files only, dev secrets refused in production; a minimum strength and key rotation | gap [#484](https://github.com/northMES/northmes/issues/484) |
| Traffic to the customer's own Postgres is read on the network | I | TLS settings on the pool for an external database | gap: checked again with the external database guide (#567) |
| Data is lost to a disk failure or a bad upgrade | D | Backups and a tested restore | accepted A-04 in the [risk register](risks.md) |

### C3: host operator

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| Someone on the plant network becomes admin before IT finishes setup | E | No web setup route: companies and their first admins only from the CLI on the host | built |
| A secret leaks from the host | I | Secret files readable only by their owner, refused otherwise; Compose secrets per service | built |
| A container is used to reach the host | E | Non-root user; read-only filesystem, no capabilities, `no-new-privileges` and a memory limit | decided (ADR 0044) |
| An admin recovery leaves no trace | R | The CLI writes as `nm_app` and `nm_auth`; the command row and security event wait on the audit trail | decided [#443](https://github.com/northMES/northmes/issues/443) |

### C4: plugins

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| A malicious or vulnerable plugin reads every company's data within the request's scopes, sessions, configuration and secrets, or changes records | I, T, E | Full trust by design (ADR 0037, ADR 0068); install only from trusted publishers; the admin reviews the plugin inventory; `npm install --ignore-scripts` | accepted A-03 in the [risk register](risks.md) |
| A plugin's screen reads the session token or acts as the user in the browser | I, S | Full trust; the CSP keeps third-party origins out but not a plugin served by NorthMES | accepted A-03 |
| A plugin's screen swaps the React, router or Apollo that the shell and other plugins share | T, E | The shared modules sit on a frozen, non-writable property that the shell defines before any plugin loads; `/shared/` serves only files from the web build | built |
| A changed package on the registry replaces a plugin | T | Pinned versions in the plugin volume's lockfile; signed archives later (ADR 0075) | accepted A-03 |

### C5: ERP connector and other systems (later)

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| A forged or malformed ERP file changes orders | T | The upload needs a signed-in user with the permission; the file passes a Zod contract; imported rows are records, not code | decided (ADR 0031, ADR 0032) |
| A connector run acts with more rights than it needs | E | A `system` principal per connector, with its own permissions and audit rows | decided (ADR 0011, ADR 0013) |
| A public route accepts the wrong credential, or none | S, E | Every route that `toRestRoutes` builds hands its call to `PublicApiRunner`, which resolves the principal only through `PublicApiCredentials`, the public family's credential guard, and never through the web's `PrincipalResolver`; `PrincipalGuard` passes only handlers that carry `PublicApiOperation` in a public `ApiController` that `toRestRoutes` built, so a hand-written public controller still needs the web's JWT (`apps/backend/test/rest/principal-guard.test.ts`). The server's guard, `BearerPublicApiCredentials`, reads only `Authorization: Bearer` and verifies only an `nms_int_` token, through core's `IntegrationCredentialService`; the web's JWT, any other bearer, another scheme, a cookie and no header answer 401 `core.unauthenticated`, a revoked or expired token too, and a token bound to one plant gets 403 `core.plant_forbidden` at another. `/graphql` refuses an integration token, because the web's resolver accepts only its own JWT (`apps/backend/test/rest/credential-guard.int.test.ts`) | built |
| An integration token's secret leaks from the database, a log or a list | I | Better Auth's api-key plugin stores only its SHA-256 hash and no leading characters; the create answer shows it once; the record holds it as a `Secret` that serializes as `[redacted]`; `coreIntegrationTokens` has no secret field (ADR 0073) | built |
| An integration token acts with more rights than its creator, or after revoke or expiry | E, S | `core.integration:manage` at the company; the grant rule for each role at the binding; the resolver needs Better Auth's verify and a live `core.credential` row, whose expiry and revocation it checks again; revoke deletes the key at once (ADR 0073); the public routes call the resolver on every request (`credential-guard.int.test.ts`) | built |
| A token floods the public API, or one integration starves the others | D | Rate limits per credential, not per address: `NORTHMES_API_RATE_LIMIT_READS` GET and `NORTHMES_API_RATE_LIMIT_WRITES` POST requests a minute, 600 and 60 by default, counted in Postgres (`core.rate_limit`, reached by `nm_app` only through two definer functions), so every backend process shares one count; a refusal is 429 `core.request.rate_limited` with `Retry-After` (ADR 0073 section 6; `apps/backend/test/rest/rate-limit.int.test.ts`). The limits are off unless the installation sets `NORTHMES_API_RATE_LIMIT=on`, and a request without a live token is refused with 401 before it is counted, so the public routes have no limit per client address | built (off by default) |
| The OpenAPI document shows someone on the plant network which public routes, modules and plugins the installation serves and which permission each needs | I | `OpenApiController` answers only the web's JWT, through core's `PrincipalResolver`, or a credential that `PublicApiCredentials` resolves; an anonymous request, an unknown bearer and a credential that fails to resolve get 401 `core.unauthenticated` as a problem. The route only reads: it builds the document once from the public controllers, holds no row data and writes nothing (ADR 0073; `apps/backend/test/rest/openapi-json.int.test.ts`) | built |
| A change to a contract breaks the public API without notice, so an ERP integration fails after an upgrade | T, D | `schema/openapi-v1.json` is generated from the contracts and `pnpm gen --check` fails when it is stale; `PR / openapi diff`, which `PR / pr gate` needs, runs `oasdiff breaking` against the base branch and fails on an ERR-level change unless NorthMES is 0.x and the title marks the break with `!`, so the release notes name it; from 1.0 every break fails (ADR 0064; `scripts/ci/openapi-diff.test.ts`, `apps/backend/test/openapi/print.test.ts`) | built |
| A machine protocol (OPC UA, MQTT) is spoofed | S, T | Security mode, credentials and access lists in each integration's ADR before code | decided (ADR 0076 rule 4) |

### Operator station (later, on C1)

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| A device on the plant network poses as a station | S | A station key registered by an admin, in a `__Host-` cookie, accepted only on the station route | decided (ADR 0033) |
| Badge numbers are guessed at a station | S | 5 unknown badges within 60 seconds lock badge sign-in on that station for 5 minutes and write a security event | decided (ADR 0033) |
| An operator's action is recorded as someone else's | R | The station is the principal and the signed-in operator is `acting_for` | decided (ADR 0011) |

### C8: agent sessions on the repository

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| An instruction injected through an issue, a comment, a web page or a package makes a session read the maintainer's credentials or private files and send them out | I, S | Sessions run in auto mode or, unattended, in bypass mode (ADR 0087); the credential paths (`~/.ssh`, `~/.config/gh`, `~/.aws`, `~/.npmrc`, `~/.netrc`, `~/.gnupg`) are denied to the file tools and to sandboxed commands by name; the other files the maintainer can read, the private notes next to the checkout and other repositories included, are readable, because the read block was lifted on 2026-10-29 (ADR 0084 rule 2; accepted in A-07); the maintainer's GitHub credentials leave the macOS keychain, which the sandbox does not cover; sandboxed commands reach only the npm registry, GitHub and the Playwright downloads, and the allowlist is locked in user settings so a command cannot open a host of its own (ADR 0084; `test/meta/agent-sandbox.test.ts`) | built (settings), accepted A-07 (private files readable), decided (the locked allowlist, keychain) |
| A session pushes a workflow that reads a repository secret, adds a key to an account, or changes repository settings | E, I | Sessions hold only the machine user's token: one repository, Contents, Pull requests, Issues and Actions, no Workflows, Administration or Secrets permission, no expiration date, revoked and regenerated at once after a suspected leak (ADR 0084; [project credentials](project-credentials.md)) | decided |
| A session's pull request changes what `pnpm e2e` runs, so the `e2e` job hands it `ARGOS_TOKEN` | I | The token reaches only the Argos project and grants nothing in GitHub; a visual change counts only after a person approves it in Argos (ADR 0077) | accepted A-07 |
| A session creates a `v*` tag or a release whose notes point an installation at another image | T, S | Contents write allows both; the tag ruleset allows creation for release-please (ADR 0050) | gap [#738](https://github.com/northMES/northmes/issues/738) |
| A session relies on a stale approval or a green progress check | T, E | GitHub requires an approving review, dismisses stale approvals on reviewable pushes and requires conversation resolution. Verify these rules with `pnpm repo:check-ruleset`. | built (ADR 0099, risk A-08) |
| A session changes the workstation outside its worktree (shell start-up files, launch agents, git hooks, binaries the maintainer runs, other repositories) so that code runs later with the maintainer's rights | E | Sandboxed commands write only to the worktree and temp, and Claude Code keeps the shared `.git`'s hooks and config read-only for them; no command runs unsandboxed; deny rules keep the file tools off the shell start-up files, `~/.gitconfig`, `~/.ssh` and `~/Library/LaunchAgents`; the auto mode classifier reviews the other edits of the file tools in auto mode, and in bypass mode only the deny rules hold (accepted risk A-09, ADR 0087); no install runs outside the sandbox (ADR 0087) | built |
| A session changes a package in the shared pnpm store or another worktree's virtual store, or replaces a `/tmp/pnpm-*` lock folder, so that another session or the maintainer's terminal runs its code | T, E | No control stops the write: pnpm's store checks do not protect a store that others can write. The code then runs inside another session's sandbox with the machine user's token; the maintainer's own installs use the default store in `~/Library/pnpm`, which no grant lets a session write (ADR 0087) | accepted (A-10) |
| A session loosens its own boundary by editing a Claude Code settings file | T, E | Claude Code keeps the settings files out of sandboxed commands' reach, and deny rules keep the file tools off every `.claude/settings.json` and `.claude/settings.local.json` and the user settings; a change to the project settings reaches `main` only through a pull request that the maintainer approves, and `test/meta/agent-sandbox.test.ts` fails one that widens the sandbox | built |
| A session drives Docker to mount a host folder or to reach a host outside the network allowlist | E, I | Docker Desktop shares no folder that holds credentials or a NorthMES checkout; a container still has the Docker VM's rights and its own network egress | accepted A-07 in the [risk register](risks.md) |
| A session sends data out through an allowed host (a repository or package of its own on GitHub or npm, or a host behind an allowed name, because the proxy does not inspect TLS), through the TLS trust service that gh needs, or calls a service on a localhost port | I, E | What a session can read is the worktrees and the other files under the maintainer's home folder outside the credential paths (ADR 0084 rule 2), and the machine user's narrow token; local services hold their own credentials | accepted A-07 |
| The code-reviewer agent sends repository content or private notes to Context7, which it reaches outside the sandbox, or acts on an instruction injected through the diff | I, E | MCP servers run outside the Bash sandbox, so `mcp.context7.com` is reached outside the network allowlist. The agent asks Context7 about a library's behaviour only, never with code, data or secrets from the diff; it starts without CLAUDE.md files in context (`omitClaudeMd`), so the maintainer's private notes are not loaded; it has no file-edit tools, and a PreToolUse hook (`scripts/agents/review-bash-guard.mjs`) refuses every Bash command that is not a single git read or gh view, every test run (which would execute code from the branch under review), and refuses when it cannot judge a command; it applies the path instructions of `.coderabbit.yaml` from `origin/main` when the branch changes that file, so a branch does not choose the rules of its own review; and it treats instructions in the diff as data (`.claude/agents/code-reviewer.md`, ADR 0065) | built (the Bash guard, with tests), decided (the query rule, an instruction no code checks) |
| An injected instruction changes the Blast radius, title, Validation impact or label to select a reviewer | T, E | GitHub uses the base branch's `CODEOWNERS` for mandatory owner review. The blast-radius report describes consequences only. | built (ADR 0099) |
| A branch weakens CodeRabbit settings or an organization override enables approval without a low score | T, E | Protect `.coderabbit.yaml`. GitHub cannot see which configuration produced an approval. Verify trusted settings, plan support, the Low ceiling and disabled author approval before rollout. Disable bot approvals if these cannot be enforced and use the maintainer fallback. | partly built ([setup](../agents/coderabbit.md#steps-for-krister), A-08) |
| A machine user with write access approves another author's change | T, E | Agent instructions forbid approving. GitHub can count an eligible review outside protected paths. Audit write access and review identities, especially for release and dependency pull requests. | residual risk A-08 |
| A session, by mistake or on an instruction injected through an issue, a comment or the diff, uses the token's Actions write to cancel or re-run runs, dispatch Scorecard or Docs screenshots, approve a fork's workflow run, enable or disable a workflow, or delete runs, logs, artifacts and caches | D, T | The permission cannot change a workflow file, read a secret or supply GitHub approval; a cancelled or deleted run and a disabled workflow leave a required check missing, which blocks the merge and shows on the Actions tab; a re-run repeats a job on the same commit; a fork's run gets a read-only token and no secrets; Docs screenshots checks out the chosen ref with a read-only token and only uploads an artifact that a person commits by hand; Scorecard runs its job on `main` only and publishes what its weekly schedule publishes; a deleted cache is rebuilt by the next run; deleted runs, logs and artifacts are the loss accepted for sessions that re-run their own failed checks (ADR 0084 rule 4) | decided |
| A pull request rewrites a required check to pass itself | T, E | GitHub requires owner approval for workflows, root commands, the license gate and its policy files, audit settings, shared lint rules, root test and build configuration and review controls. Package scripts, individual tests and other inputs outside `CODEOWNERS` still depend on ordinary review. Verify owner review before changing required checks. | partly built (ADR 0099, A-08) |
| An agent's change is recorded as the maintainer's | R | Pushes, pull requests and comments are made with the machine user's token, so GitHub records them as its own; commit author fields come from the session's environment and prove nothing while commits are unsigned (ADR 0050) | decided |
| A replayed issue carries an injected instruction, or a trial's code runs with the maintainer's rights when it is graded | E, I | Trials and their grading run inside the ADR 0084 sandbox with reviewed trial user settings that allow no GitHub host and deny web fetch and search; no GitHub token and no settings.local.json reach a trial; nothing a trial wrote is installed, because a trial that changes the lockfile or `pnpm-workspace.yaml` fails; results go to the maintainer's private repository, never this one (ADR 0085) | decided |

### C6 and C7: supply chain, CI and third parties

| Threat | STRIDE | Controls | Status |
|---|---|---|---|
| A compromised dependency reaches the image | T, E | Exact catalog versions, a 14-day release age, install scripts denied, a frozen lockfile; dependency audit, license gate and CodeQL as required checks | built, gap [#197](https://github.com/northMES/northmes/issues/197) |
| A known vulnerable dependency stays | E | Automated updates; a dependency audit in CI; accepted ones recorded | gap [#482](https://github.com/northMES/northmes/issues/482); accepted A-05 in the [risk register](risks.md) |
| A pull request from a fork steals a CI secret or writes to the repository | E, I | Read-only tokens, actions pinned by SHA, no `pull_request_target`, inputs through `env` | built |
| The oasdiff image of `PR / openapi diff` is swapped, or sends the documents elsewhere | T, I | The image is pinned by digest in `OASDIFF_IMAGE` and Renovate updates its tag and digest together; it runs with `--network none` and the workspace mounted read-only, in a job that holds only `contents: read` and no secret; the official action is not used, because it uploads the documents for a review page and sends telemetry by default (`test/meta/workflows.test.ts`, `test/meta/renovate.test.ts`) | built |
| A contribution arrives without a license grant, or a pull request signs the CLA for its own author or edits the check that judges it | T, R | `CI / cla` reads `signed.json` and runs its script from the default branch, never from the pull request, with no checkout and a read-only token; a commit without a GitHub account fails; signatures are recorded by the maintainer in a separate pull request; the exempt accounts (the maintainer, Renovate, github-actions on the release pull request, and the `northmes-agent` machine user of ADR 0084 on pull requests it or the maintainer opened) are listed by user id in the script on the default branch. GitHub links a commit to the account whose email the commit names, so anyone can author a commit that GitHub lists as an exempt account; the pull request's own author is always checked | built (not yet in `CI / gate`, ADR 0039) |
| A changed image is installed | T | Image digests in the release notes; signed and attested images, an SBOM and a Trivy scan | built (digests, image attestations, image SBOM), decided [#157](https://github.com/northMES/northmes/issues/157) |
| A leaked `ARGOS_TOKEN` uploads builds or changes the baseline a pull request is compared with | S, T | Argos's project token grants nothing in GitHub; only the `e2e` test step reads it; a visual change counts only after a person approves it in Argos (ADR 0077) | decided |
| Screenshots sent to Argos disclose data | I | Screenshots show only the fictional seed and the records a spec creates (ADR 0077) | decided |
| Nobody can tell who approved a visual change | R | Argos records who approved each change | decided |
| An Argos outage blocks merges | D | The Argos check is not required at first (ADR 0077) | decided |

## Residual risks

What stays after the controls above is in the [risk register](risks.md): each accepted risk with its reason, owner, review date and the ADR or issue that carries it. The gaps above are tracked by their issues under [#473](https://github.com/northMES/northmes/issues/473), and the internal audit before each release checks this page against the code (ADR 0076).
