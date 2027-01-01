---
status: "proposed"
date: 2027-01-01
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: dashboard review
informed: contributors, coding agents
release: "1"
needs-confirmation: ""
---

# Authorize the first personal dashboard tab by plant access

## Context and problem statement

[ADR 0078](0078-dashboard-tabs-in-core-with-a-users-own-tabs-guarded-by-the-user-id-in-row-level-security.md) lets a viewer save a personal tab because the locked row identifies its owner. A viewer at a new company has no row to lock. Granting `core.dashboardTab:manage` would also let the viewer change shared tabs.

## Decision drivers

* Keep ownership and company selection under server control.
* Keep creation on the command bus and preserve the existing row policies.
* Make retries safe across plants of the same company.

## Considered options

* Check plant access for the registered first-tab command.
* Create a tab for every user when assigning a role.

## Decision outcome

Check plant access when the user asks for a personal tab. `coreCreatePersonalDashboardTab` takes no arguments. The handler takes the user ID from the principal and the company from the request plant. A transaction lock on that company and owner serializes concurrent requests. The handler returns the first existing personal tab by position and ID, or inserts an empty **My dashboard** at company scope. A retry preserves the saved layout and version.

### Changes to ADR 0012

For `core.createPersonalDashboardTab` only, step 3 of [ADR 0012](0012-commands-as-the-single-write-path.md) checks that the principal is a user with a user ID and can open the request plant. The bus compares the registered command object by identity. A copied command with the same name or contract still requires its declared permission. Integration principals cannot create personal tabs.

### Changes to ADR 0078

Extend the personal ownership rule to creation. The existing `ownerOf` check still applies to saves. Shared changes still require `core.dashboardTab:manage` at the tab's scope. The database continues to check the transaction's user ID and read scopes on personal inserts.

### Consequences

The host now depends on one core command registration. A second feature needing a similar exception should prompt review of a general ownership rule in the SDK.

### Confirmation

* `apps/backend/test/command-bus.test.ts` checks refusal for a copied command, an integration, an empty user ID and missing plant access.
* `apps/backend/test/modules/core/dashboard-save.int.test.ts` checks concurrent creation, isolation between owners and preservation of existing layouts.
* `e2e/first-plant.spec.ts` checks creation, saving and reloading the selected tab.

## Pros and cons of the options

Checking the registered command isolates the exception but couples the bus to core. Creating tabs during role assignment avoids a new command but writes unused rows and leaves existing viewers without tabs.

## More information

[ADR 0008](0008-row-level-security-with-transaction-local-scopes.md) describes the scope settings used by the row policies.
