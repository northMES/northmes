// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { StockUnitCode } from '@northmes/contracts';
import type { Generated } from 'kysely';

/** planning.production_order, as its migration creates it. */
export interface ProductionOrderTable {
  parent_order_id: string | null;
  id: Generated<string>;
  scope_id: string;
  version: Generated<number>;
  number: string;
  article_id: string;
  /** numeric(18,6), which pg reads as decimal text. */
  quantity: string;
  stock_unit: StockUnitCode | null;
  stock_unit_verified_by: string | null;
  stock_unit_verified_at: Date | null;
  deadline_date: Date | null;
  deadline_time: string | null;
  priority: number | null;
  creation_priority: number | null;
  priority_edited: Generated<boolean>;
  creation_deadline_date: Date | null;
  creation_deadline_time: string | null;
  status: Generated<'planned' | 'released'>;
}

/**
 * The Kysely table types of the planning module, by schema-qualified name. They are written by
 * hand until generated types arrive (ADR 0006), so they change with every planning migration.
 */
export interface PlanningDatabase {
  'planning.stock_count': {
    id: Generated<string>;
    scope_id: string;
    warehouse_id: string;
    article_id: string;
    version: number;
    quantity: string;
    stock_unit: StockUnitCode;
    reason: string;
    counted_by: string;
    counted_at: Generated<Date>;
  };
  'planning.demand_detail': {
    id: string;
    scope_id: string;
    version: number;
    production_order_id: string;
    production_order_number: string;
    production_order_version: number;
    customer_order_line_id: string;
    line_number: number;
    line_version: number;
    customer_order_id: string;
    customer_order_number: string;
    customer_id: string;
    article_id: string;
    quantity: string;
  };
  'planning.customer_order': {
    id: string;
    scope_id: string;
    version: Generated<number>;
    number: string;
    customer_id: string;
    customer_own_number: string | null;
  };
  'planning.customer_order_line': {
    id: string;
    scope_id: string;
    company_id: string;
    version: Generated<number>;
    customer_order_id: string;
    line_number: number;
    article_id: string;
    stock_unit: StockUnitCode;
    quantity: string;
    allocated_quantity: Generated<string>;
    expected_delivery_date: Date;
  };
  'planning.customer_order_line_detail': PlanningDatabase['planning.customer_order_line'] & {
    order_number: string;
    customer_own_number: string | null;
    customer_id: string;
  };
  'planning.production_order_demand': {
    id: Generated<string>;
    scope_id: string;
    company_id: string;
    version: Generated<number>;
    production_order_id: string;
    customer_order_line_id: string;
    quantity: string;
    retired_at: Date | null;
  };
  'planning.job_order_detail': Pick<
    PlanningDatabase['planning.job_order'],
    | 'id'
    | 'scope_id'
    | 'version'
    | 'production_order_operation_id'
    | 'quantity'
    | 'equipment_id'
    | 'tool_id'
    | 'setup_start_at'
    | 'run_start_at'
    | 'end_at'
    | 'status'
  > &
    Pick<
      PlanningDatabase['planning.production_order_operation'],
      | 'production_order_id'
      | 'source_operation_id'
      | 'source_operation_version'
      | 'sequence'
      | 'display_number'
      | 'name'
      | 'cycle_time_s'
    > & {
      operation_status: string;
      planned_setup_s: number | null;
      planned_run_s: number | null;
      frozen_rates: {
        cycleTimeEntry: {
          value: number;
          unit: 'SECOND' | 'MINUTE' | 'PIECES_PER_HOUR' | 'PIECES_PER_MINUTE';
        };
        cycleSeconds: number;
        piecesPerCycle: string;
        cyclesPerPiece: string;
        retoolSeconds: number;
        fixedSeconds: number;
        planningFactor: number;
        idealSecondsPerPiece: number;
      } | null;
      cycle_time_entry: { value: number; unit: string };
      retool_time_entry: { value: number; unit: string } | null;
      fixed_time_entry: { value: number; unit: string } | null;
      lead_time_entry: { value: number; unit: string } | null;
    };
  'planning.plant_plan_state': {
    id: Generated<string>;
    scope_id: string;
    version: Generated<number>;
    revision: Generated<string>;
  };
  'planning.production_order_material': {
    stock_unit: StockUnitCode | null;
    created_by: string;
    created_at: Generated<Date>;
    retired_by: string | null;
    supersedes_id: string | null;
    id: Generated<string>;
    version: Generated<number>;
    scope_id: string;
    production_order_operation_id: string;
    article_id: string;
    source_warehouse_id: string;
    quantity: string;
    note: string | null;
    retired_at: Date | null;
  };
  'planning.production_order_operation': {
    is_locked: Generated<boolean>;
    materials_changed_at: Date | null;
    id: Generated<string>;
    scope_id: string;
    production_order_id: string;
    version: Generated<number>;
    sequence: number;
    display_number: string;
    name: string;
    source_operation_id: string;
    source_operation_version: number;
    quantity: string;
    cycle_time_s: number;
    cycle_time_entry_value: number;
    cycle_time_entry_unit: string;
    retool_time_entry_value: number | null;
    retool_time_entry_unit: string | null;
    fixed_time_entry_value: number | null;
    fixed_time_entry_unit: string | null;
    lead_time_entry_value: number | null;
    lead_time_entry_unit: string | null;
    retool_time_s: number;
    fixed_time_s: number;
    lead_time_s: number;
    oee_target_ratio: number | null;
    pieces_per_cycle: string;
    cycles_per_piece: string;
    send_ahead_quantity: string;
    status: Generated<string>;
  };
  'planning.job_order': {
    split_number: number | null;
    planning_version: number | null;
    planning_actor_id: string | null;
    id: Generated<string>;
    scope_id: string;
    version: Generated<number>;
    production_order_operation_id: string;
    quantity: string;
    status: Generated<string>;
    equipment_id: string | null;
    tool_id: string | null;
    setup_start_at: Date | null;
    run_start_at: Date | null;
    end_at: Date | null;
  };
  'planning.production_order': ProductionOrderTable;
}
