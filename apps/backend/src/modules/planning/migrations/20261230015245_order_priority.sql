-- migration: expand
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

alter table planning.production_order
  add column priority integer check (priority between 1 and 9999);
