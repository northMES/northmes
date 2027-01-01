-- migration: expand
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

-- Capture the original priority on first edit so retries also work for existing orders.
-- An originally unassigned priority stays null even after several edits.
alter table planning.production_order
  add column creation_priority integer check (creation_priority between 1 and 9999),
  add column priority_edited boolean not null default false;
