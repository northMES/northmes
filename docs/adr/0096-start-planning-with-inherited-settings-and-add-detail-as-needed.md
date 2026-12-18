---
status: proposed
date: 2026-12-18
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: Krister Johansson
informed: core and planning contributors
release: "1"
needs-confirmation: "maintainer (the minimum planning path)"
---

# Start planning with inherited settings and add detail as needed

## Context and problem statement

A planner who adds a machine that works ordinary plant hours should not have to enter its shifts again. A new setting for a more detailed plan can accidentally make even this ordinary case require more setup.

## Decision drivers

* A planner must be able to tell which hours and deadlines the plan assumes.
* A plant needs a usable plan before it can supply every optional detail.

## Considered options

* Inherit settings and ask only for missing facts that the operation needs.
* Require explicit settings for every machine and order.

## Decision outcome

Chosen option: "Inherit settings and ask only for missing facts that the operation needs", because most machines can share a calendar and most orders can share a deadline rule.

Use the plant calendar unless a machine has its own. Apply overtime and closures at their recorded scope. For planning rules, use the plant value, then the company value, then the documented default. Show the effective value and its source where the planner can change it. Keep overrides optional and reveal their additional fields only when needed.

For a stock order, ask for an article with an active routing, a quantity and a deadline date. Suggest an order number. Do not require a customer order, ERP connection, priority or deadline time. A job order without a placement stays visible under Not placed.

Keep the plant prerequisites in [ADR 0066](0066-companies-created-by-the-cli-plant-slugs-unique-per-installation-company-settings-at-settings-and-an-onboarding-wizard-before-a-plant-opens.md). For example, a plant needs confirmed working hours. Offer a shift pattern to confirm rather than silently counting unknown hours as capacity. When a required fact has no safe default, name it and show where to supply it.

### Consequences

* Good, because a planner can enter shared hours once and record only the exceptions.
* Bad, because a change to an inherited setting can affect many machines or orders. The source must stay visible.

### Confirmation

* `e2e/machines.spec.ts` saves a machine with just a code, name and group. It checks the plant calendar, the initial plannable flag and an explicit opt-out.
* `e2e/planning/planning-defaults.spec.ts` enters only the three stock order inputs and checks the plant deadline and both job orders on the Gantt. Keep this path free of setup steps when adding optional settings.
* `apps/web/test/modules/planning/new-order-screens.test.tsx` creates the same order with empty company and plant rules and checks the default deadline.
* When planning reads persisted machines and calendars, extend `e2e/planning/planning-defaults.spec.ts` to open a new plant, accept the proposed shift, and place a job order on its first machine without a machine override. The current G1 tests cannot verify that handoff.

## Pros and cons of the options

### Inherit settings

* Good, because a new optional rule does not add a step to every order.
* Bad, because tests with a configured plant alone can hide a missing default.

### Require explicit settings

* Good, because every choice is local to the record.
* Bad, because copied shifts can fall out of date when plant hours change.

## More information

[ADR 0025](0025-plant-calendars-shift-patterns-and-the-production-day.md) defines calendar scope. [ADR 0027](0027-planned-duration-formula-and-override-precedence.md) defines the date-only deadline default.
