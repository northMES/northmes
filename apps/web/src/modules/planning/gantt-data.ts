// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The seam between the order Gantt and its data (plan 18, Data loading): a data source answers a
// range and a filter with one snapshot in epoch milliseconds, with the analysis the view draws
// already in it. The screen never knows which source it has. Phase 1 has one source, the fixture G1
// of @northmes/planning-domain with its expected values as the analysis; the GraphQL source of
// planningGantt and the domain functions replace it value by value in phase 2.

import type {
  BindingConstraint,
  BindingConstraintKind,
  CalendarDeviation,
  CalendarVersion,
  ChainRow,
  ConstraintCode,
  ConstraintKind,
  EarlyOrder,
  RowFloat,
  Release as RowRelease,
  Run,
  RunResult,
  SavedSetup,
  WorkloadBucket,
} from '@northmes/planning-domain';
import type { InventoryArticle, InventoryWarehouse, StockBalance } from './inventory-data.ts';
import type { PlanningPreview } from './planning-preview.ts';

export type {
  BindingConstraint,
  BindingConstraintKind,
  CalendarDeviation,
  ChainRow,
  ConstraintCode,
  ConstraintKind,
  EarlyOrder,
  RowFloat,
  RowRelease,
  Run,
  RunResult,
  SavedSetup,
  WorkloadBucket,
};

import type { EnteredOrders } from './entered-orders.ts';
import type { EffectivePlanningRules } from './planning-rules.ts';
import type { zoomLevelIds } from './timeline/time-scale.ts';

/** The levels of the zoom ladder, finest first, by their URL ids (ADR 0089, Zoom levels). */
export type ZoomLevel = (typeof zoomLevelIds)[number];

/** The filters of a load through the data seam: Late only and the order search (plan 18). */
export interface GanttFilter {
  /** Late only: orders late at now. */
  readonly lateOnly?: boolean;
  /** Search by order number. */
  readonly search?: string;
}

export interface GanttLoadInput {
  /** The first instant of the visible range, ISO 8601. */
  readonly from: string;
  /** The instant after the visible range, ISO 8601. */
  readonly to: string;
  readonly filter: GanttFilter;
  /**
   * The plant's planning rules as saved (#766): the mock source applies them to its plan; a server
   * source reads the plant's rules itself and ignores them.
   */
  readonly rules?: EffectivePlanningRules;
  /**
   * The orders entered by hand on mock data (#768): the mock source adds them to its plan; a server
   * source has them in its own records and ignores them.
   */
  readonly entered?: EnteredOrders;
  /** The page state a mock source answers with instead of its data (design D3, DR17 to DR22). */
  readonly preview?: PlanningPreview;
}

/** A machine without its own shift pattern inherits the plant versions (ADR 0025). */
export type GanttCalendar = {
  readonly name: string;
  readonly machineVersions?: ReadonlyMap<string, readonly CalendarVersion[]>;
  readonly deviations?: readonly CalendarDeviation[];
} & (
  | { readonly versions: readonly CalendarVersion[] }
  | {
      /** ISO weekdays, 1 for Monday to 7 for Sunday, that are working days. */
      readonly weekdays: readonly number[];
      readonly shift: { readonly start: string; readonly end: string };
      readonly breaks: readonly { readonly start: string; readonly end: string }[];
      readonly workingSecondsPerDay: number;
    }
);

export interface GanttEquipment {
  readonly id?: string;
  readonly code: string;
  readonly name: string;
  readonly group: string;
  readonly isPlannable: boolean;
  /** Existing placements remain visible even after this machine stops accepting work. */
  readonly unavailableReason?: 'archived' | 'not plannable';
  /** The name of the machine's calendar. */
  readonly calendar: string;
}

export interface GanttRates {
  readonly cycleSeconds: number;
  readonly piecesPerCycle: number;
  readonly cyclesPerPiece: number;
  readonly planningFactor: number;
  readonly retoolSeconds: number;
  readonly fixedSeconds: number;
}

export interface GanttOperation {
  /** The released operation's version for a lock change. Examples have none. */
  readonly version?: number;
  /** The display number, such as 1001.10, which is the operation's id in the snapshot. */
  readonly id: string;
  readonly displayNumber: string;
  readonly sequence: number;
  readonly name: string;
  readonly quantity: number;
  readonly quantityText?: string;
  readonly rates: GanttRates;
  readonly leadTimeS: number;
  readonly sendAheadQuantity: number;
  readonly sendAheadQuantityText?: string;
  readonly isLocked: boolean;
  /** The plant query skipped assignments, so an empty list says nothing about eligibility. */
  readonly assignmentsUnavailable?: boolean;
  readonly allowedEquipment: readonly string[];
}

/** A working segment of a placed job order: a span in open time. */
export interface GanttSegment {
  readonly fromMs: number;
  readonly toMs: number;
}

/** Where a job order lies: setup start, run start and end, with its working segments. */
export interface GanttPlacement {
  readonly setupStartMs: number;
  readonly runStartMs: number;
  readonly endMs: number;
  readonly segments: readonly GanttSegment[];
}

export type JobOrderStatus = 'planned' | 'started' | 'finished';

export interface GanttJobOrder {
  /** Exact stock quantity for a split, before conversion for timeline calculations. */
  readonly quantityText?: string;
  readonly toolId?: string | null;
  readonly tools?: readonly {
    toolId: string;
    code: string;
    name: string;
    piecesPerCycle: string | null;
  }[];
  readonly timesForTool?: (toolId: string | null) => NonNullable<GanttJobOrder['machineTimes']>;
  /** Decimal counts for whole-cycle rounding when a placed job is split. */
  readonly frozenCounts?: { readonly piecesPerCycle: string; readonly cyclesPerPiece: string };
  readonly machineTimes?: ReadonlyMap<
    string,
    Pick<GanttJobOrder, 'rates' | 'plannedSetupS' | 'plannedRunS'>
  >;
  readonly version?: number;
  readonly id: string;
  readonly orderId: string;
  readonly operationId: string;
  readonly displayNumber: string;
  /** The machine's code; a job order without one sits in the Not placed row. */
  readonly equipment?: string;
  readonly quantity: number;
  readonly status: JobOrderStatus;
  /**
   * Where the row lies; a job order without a placement sits in the Not placed row, unless it
   * awaits its placement from a time chunk (`awaitingPlacement`).
   */
  readonly placement?: GanttPlacement;
  readonly plannedSetupS: number;
  readonly plannedRunS: number;
  readonly rates: GanttRates;
  /** The actual start of a started row. */
  readonly actualStartMs?: number;
  /** Whether another planner's live soft lock holds the row (plan 07, Held). */
  readonly held?: boolean;
  readonly holderId?: string;
  readonly holderName?: string | null;
  readonly takenAt?: string;
  readonly reservationId?: string;
  readonly reservedByMe?: boolean;
  /**
   * Whether the row is placed but its placement comes with a time chunk the view has not loaded
   * (ADR 0089): it is not in the Not placed row, and its order shows the row list's span.
   */
  readonly awaitingPlacement?: true;
}

export type OrderStatus = 'planned' | 'released';

export interface GanttOrder {
  readonly parentOrder?: { readonly id: string; readonly number: string };
  readonly id: string;
  readonly number: string;
  readonly article: string;
  readonly articleName?: { readonly text: string; readonly locale?: string };
  readonly quantity: number;
  readonly quantityText?: string;
  /** The deadline as a plant date, "2026-11-06". */
  readonly deadlineDate?: string;
  readonly deadlineTime?: string;
  readonly missingOperations?: true;
  /** The deadline instant the server computed with the plant's deadline rule (plan 18). */
  readonly deadlineMs?: number;
  readonly priority: number | null;
  /** The order color, a palette token name such as palette-1. */
  readonly color: string;
  readonly status: OrderStatus;
  /**
   * The order's span from its first setup start to its last end, as the row list carries it, so a
   * summary row shows before its job orders load (ADR 0089); none while nothing is placed.
   */
  readonly span?: { readonly fromMs: number; readonly toMs: number };
  /**
   * Who owns the order's master fields: the ERP, or NorthMES for an order created in the app. The
   * one source of ownership; `origin` only adds the details.
   */
  readonly owner: RecordOwner;
  readonly operations: readonly GanttOperation[];
  readonly jobOrders: readonly GanttJobOrder[];
  /** Where the order came from; a snapshot without the planning pages' data leaves it out. */
  readonly origin?: OrderOrigin;
  /**
   * The ERP's free fields on an imported order, kept as sent for display (plan 07, external
   * data), in the order the ERP sent them; board fields can show them by key (#762).
   */
  readonly externalData?: readonly ExternalDataEntry[];
}

/** One free field the ERP sent with an order: its key and its value as text. */
export interface ExternalDataEntry {
  readonly key: string;
  readonly value: string;
}

/**
 * A field a module contributes to the block fields slot `planning/board/block-fields/v1` (plan 07;
 * ADR 0068): per job order id, the short text a block draws at its trailing edge, the words the
 * block's name carries and the value its hover card lists (#762).
 */
export interface ModuleField {
  /** The contribution's id, such as connector.erpChange. */
  readonly id: string;
  readonly label: string;
  /** The module that contributes it, which the board settings page names as the source. */
  readonly module: string;
  readonly values: Readonly<
    Record<
      string,
      { readonly text: string; readonly accessibleText: string; readonly hoverText: string }
    >
  >;
}

/** Who owns a record's master fields: the ERP through the connector, or NorthMES itself. */
export type RecordOwner = 'erp' | 'northmes';

/**
 * Where an order came from (plan 07, field ownership): the import that brought an imported order,
 * or the creator of an order created in NorthMES. Who owns the order's master fields is the
 * order's own `owner`; the origin only adds the details.
 */
export interface OrderOrigin {
  readonly importedAtMs?: number;
  readonly createdAtMs?: number;
  readonly createdBy?: string;
  /** The version of the article's routing the order's operations were copied from. */
  readonly routingVersion?: number;
}

export interface Customer {
  readonly code: string;
  readonly name: string;
}

/** One customer order line (plan 07, customer orders and demand) and the order that supplies it. */
export interface CustomerOrderLine {
  readonly id: string;
  readonly customerOrder: string;
  /** The customer's own order number. */
  readonly customersReference: string;
  readonly customerCode: string;
  readonly line: number;
  readonly article: string;
  readonly quantity: number;
  /** The wanted date as a plant date, "2026-11-06". */
  readonly wantedDate: string;
  /** The id of the production order that supplies the line; none while there is none. */
  readonly productionOrderId?: string;
  /** The slug of the plant that delivers the line, which a company admin sets (design #728). */
  readonly deliveringPlant?: string;
}

/** A plant of the company that a customer order line names, with the name a page shows. */
export interface CompanyPlant {
  readonly slug: string;
  readonly name: string;
}

export interface RoutingOperation {
  readonly rates?: GanttRates;
  readonly leadTimeS: number;
  readonly sendAheadQuantity: number;
  readonly sequence: number;
  readonly name: string;
  readonly allowedEquipment: readonly string[];
}

/** A routing as planning reads it: the article's operations and their allowed machines. */
export interface Routing {
  readonly article: string;
  readonly version: number;
  readonly operations: readonly RoutingOperation[];
}

export interface HistoryChange {
  readonly field: string;
  readonly before: string;
  readonly after: string;
}

/** One entry of an order's history (design ui-222, DE3): who changed what, where and why. */
export interface HistoryEntry {
  readonly id: string;
  readonly atMs: number;
  readonly by: string;
  readonly surface: string;
  readonly reason?: string;
  readonly summary: string;
  readonly changes: readonly HistoryChange[];
}

/** The ERP connection as configured in Settings: its name is a value, never part of a label. */
export interface ErpConnection {
  readonly name: string;
  /** The instant of the last import, "ERP data as of". */
  readonly importedAtMs: number;
}

/** One line of a row's constraint list (plan 18, The constraint list of a row), rendered as text. */
export interface ConstraintLine {
  readonly kind: ConstraintKind;
  /** The line as text: the kind, its value in plant time, and whether it holds. */
  readonly text: string;
  readonly holds: boolean;
  /** The conflict code of a broken line, such as LEAD_TIME. */
  readonly code?: ConstraintCode | 'PRECEDENCE';
  readonly splitSourceId?: string;
  /** The other rows or orders a broken line involves, by display number or order number. */
  readonly involves?: readonly string[];
  /** The instant that clears a broken release or last-piece line. */
  readonly clearsAtMs?: number;
}

export interface JobOrderAnalysis {
  /** The row's float values; none while they are unknown. */
  readonly float?: RowFloat;
  readonly release?: RowRelease;
  readonly constraints: readonly ConstraintLine[];
}

export interface OrderChain {
  readonly rows: readonly ChainRow[];
  /** The display numbers of the order's critical rows. */
  readonly criticalRows: readonly string[];
  /** Whether the chain stopped at the row limit before it reached a root. */
  readonly continues: boolean;
}

export type OrderAnalysis = (
  | { readonly late: boolean; readonly slackElapsedS: number }
  | { readonly late: false; readonly slackElapsedS: undefined }
) & {
  /** When late, the working time on the last row's machine that the order is late by. */
  readonly lateByWorking?: { readonly seconds: number; readonly equipment: string };
  readonly plannedStartMs?: number;
  readonly plannedEndMs?: number;
  readonly chain?: OrderChain;
};

export interface GanttAnalysis {
  /** By job order id. */
  readonly jobOrders: Readonly<Record<string, JobOrderAnalysis>>;
  /** By order id. */
  readonly orders: Readonly<Record<string, OrderAnalysis>>;
  readonly workload: readonly WorkloadBucket[];
}

export interface GanttSettings {
  readonly deadlineRule: 'endOfShift' | 'startOfDay';
  readonly shiftEndForDeadline: string;
  readonly frozenHours: number;
  readonly leadTimeBasis: 'elapsed' | 'working';
  readonly retoolOverlapsLeadTime: boolean;
}

/** What the order Gantt draws: the plant week in epoch milliseconds, with its analysis. */
export interface GanttSnapshot {
  readonly pendingSplits?: ReadonlySet<string>;
  /** The id of the fixture a mock source answers with, such as G1; a server source sets none. */
  readonly fixture?: string;
  readonly plant: {
    readonly slug: string;
    readonly timeZone: string;
    /** The production day start, "06:00" (ADR 0025). */
    readonly productionDayStart: string;
  };
  readonly settings: GanttSettings;
  readonly nowMs: number;
  /** The end of the frozen window, now plus frozenHours. */
  readonly fenceMs: number;
  /** The plant calendar, which summary rows shade and the machines of G1 share. */
  readonly calendar: GanttCalendar;
  /** The equipment groups, each with its color as a palette token name when it has one. */
  readonly equipmentGroups: readonly {
    readonly code: string;
    readonly name: string;
    readonly color?: string;
  }[];
  readonly equipment: readonly GanttEquipment[];
  readonly productionOrders: readonly GanttOrder[];
  /** The runs over the orders (ADR 0083): the draft's until Save, then the committed ones. */
  readonly runs?: readonly Run[];
  readonly analysis: GanttAnalysis;
  // What the planning pages beside the Gantt show (the production order page and the lists); a
  // source that answers the Gantt alone leaves them out.
  readonly erp?: ErpConnection;
  readonly plants?: readonly CompanyPlant[];
  readonly customers?: readonly Customer[];
  readonly customerOrderLines?: readonly CustomerOrderLine[];
  readonly routings?: readonly Routing[];
  /** The history of each order, newest first, by order id. */
  readonly history?: Readonly<Record<string, readonly HistoryEntry[]>>;
  /** The stock the material warnings read; none from a source that answers without it. */
  readonly stock?: GanttStock;
  /** The fields the installed modules contribute to the block fields slot (#762). */
  readonly moduleFields?: readonly ModuleField[];
}

/** A movement the ERP plans itself, dated by plant date (plan 07): a purchase, a transfer. */
export interface ErpMovement {
  readonly kind: 'purchase' | 'purchaseRequisition' | 'transferIn' | 'transferOut';
  readonly reference: string;
  readonly warehouse: string;
  readonly article: string;
  /** Signed: incoming is positive. */
  readonly quantity: number;
  /** The plant date, "2026-11-09". */
  readonly date: string;
}

/** The material a routing operation consumes per piece, from a warehouse. */
export interface OperationMaterial {
  /** The article of the routing, as an order names it. */
  readonly article: string;
  readonly sequence: number;
  /** The material's article number. */
  readonly material: string;
  readonly perPiece: number;
  readonly warehouse: string;
}

/**
 * The stock a plan reads for its material warnings (plan 07): the stock snapshot of the last
 * import, the ERP's own movements and what each operation consumes. A source without it leaves it
 * out, and no warning shows.
 */
export interface GanttStock {
  readonly stockAsOfMs: number;
  readonly nextImportMs?: number;
  /** The last plant date the projection covers. */
  readonly projectedTo: string;
  readonly countPurchaseRequisitions: boolean;
  readonly warehouses: readonly InventoryWarehouse[];
  readonly articles: readonly InventoryArticle[];
  readonly balances: readonly StockBalance[];
  readonly erpMovements: readonly ErpMovement[];
  readonly operationMaterials: readonly OperationMaterial[];
  /** Where an order's output goes. */
  readonly outputWarehouse: string;
}

/**
 * Everything a view of the plan reads besides its orders: the plant, its rules and calendar, the
 * machines, the runs and what the planning pages show. A row page carries it.
 */
export type GanttFrame = Omit<GanttSnapshot, 'productionOrders' | 'analysis'>;

/** The most orders a page of the row list holds (ADR 0016). */
export const ganttPageSize = 100;

/**
 * The guard on the row list (ADR 0089, M-101): a filter that matches more orders than this fails
 * with `planning.gantt.too_many_orders`, counted on the first page. The working default is the row
 * model spike SP3b measures; its verdict may lower it.
 */
export const ganttMaxOrders = 1_250;

/**
 * A page of the row list as a Relay connection asks for it (ADR 0016): the first n after a cursor,
 * or the last n before one, n from 1 to `ganttPageSize`.
 */
export type GanttPageRequest =
  | { readonly first: number; readonly after?: string }
  | { readonly last: number; readonly before?: string };

/**
 * A page of the order Gantt's row list (ADR 0089): production orders in the autoplan order, each
 * with its operations, its span and its job orders without their placements, which load per time
 * chunk. A job order with a machine is placed and takes its placement from the chunks it overlaps;
 * one without a machine sits in the Not placed row. `totalCount` counts every order the filter
 * matches.
 */
export interface GanttRowsPage {
  readonly frame: GanttFrame;
  readonly orders: readonly GanttOrder[];
  readonly pageInfo: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly startCursor?: string;
    readonly endCursor?: string;
  };
  readonly totalCount: number;
}

/** The job orders whose span from setup start to end overlaps a time chunk, placements included. */
export interface GanttChunk {
  readonly jobOrders: readonly GanttJobOrder[];
}

/** What only a mock source reads; a server source ignores it (see GanttLoadInput). */
export type GanttLoadOptions = Pick<GanttLoadInput, 'rules' | 'entered' | 'preview'>;

/**
 * Where the order Gantt and the board read from. The two views load their rows apart from their
 * job orders, which load per time chunk (ADR 0089); the record pages and the job order table read
 * one snapshot over a range until their own queries exist.
 */
export interface GanttDataSource {
  /** Plant board: align dates before loading placements, then join their orders with unplaced work. */
  readonly loadBoardFrame?: () => Promise<GanttRowsPage>;
  readonly loadBoard?: (orderIds: readonly string[]) => Promise<GanttRowsPage>;
  readonly watchBoardRange?: (
    fromMs: number,
    toMs: number,
    jobs: readonly GanttJobOrder[],
    orders: readonly GanttOrder[],
  ) => () => void;
  readonly load: (input: GanttLoadInput) => Promise<GanttSnapshot>;
  /** A page of the row list; a page without a cursor fails above `ganttMaxOrders`. */
  readonly loadRows: (
    filter: GanttFilter,
    page: GanttPageRequest,
    options?: GanttLoadOptions & {
      /** Limit a board batch to these orders. */
      readonly orderIds?: readonly string[];
      /** Use full order pages. */
      readonly fullPages?: boolean;
      /** The plant board only draws orders with jobs, including unplaced work. */
      readonly withJobsOnly?: boolean;
      /** The board filter only needs order numbers and spans. */
      readonly summariesOnly?: boolean;
    },
  ) => Promise<GanttRowsPage>;
  /** The job orders placed in a chunk, [from, to) as ISO 8601 instants. */
  readonly loadChunk: (
    from: string,
    to: string,
    filter: GanttFilter,
    options?: GanttLoadOptions,
  ) => Promise<GanttChunk>;
}

export { g1DataSource, snapshotSource } from './gantt-data-g1.ts';
