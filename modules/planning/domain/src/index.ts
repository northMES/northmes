// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The planning domain package (ADR 0057): pure functions over plain data, with no Nest, React or
// database. The scheduling functions of plan 07 and plan 18 land here story by story, on the
// calendar kernel of ADR 0025; the package also holds the fixture G1 that the order Gantt in
// apps/web reads as its mock data.
export {
  availabilityOf,
  type CalendarDeviation,
  type CalendarVersion,
  type ClockSpan,
  deadlineMs,
  expandCalendar,
  resolveLocalDateTime,
  resolveWallClock,
  type Shift,
  shiftsOn,
  type WeeklyCalendarInput,
  type WorkingCalendar,
  weeklyCalendar,
} from './calendar/calendar.ts';
export {
  addWork,
  clipWindows,
  nextWorkingInstant,
  normalizeWindows,
  type Placement,
  subtractWindows,
  subtractWork,
  unionWindows,
  type Window,
  type Windows,
  workBetween,
} from './calendar/windows.ts';
export {
  type CascadeOptions,
  type CascadeResult,
  type CascadeStop,
  type Conflict,
  type ConflictKind,
  cascade,
  type Move,
  type MoveReason,
  type MoveRefusal,
  type PlacedMove,
  placeUnderRelease,
} from './cascade.ts';
export {
  type ConstraintCode,
  type ConstraintKind,
  type ConstraintLine,
  constraintsOf,
} from './constraints-of.ts';
export {
  bindingText,
  type ChainResult,
  type ChainRow,
  chainRowLimit,
  criticalChain,
} from './critical-chain.ts';
export {
  cyclesFor,
  oneCycleSeconds,
  plannedSeconds,
  type Rates,
  runSecondsFor,
  setupSeconds,
} from './duration.ts';
export {
  type GanttExpected,
  type GanttFixture,
  g1,
  g1Expected,
  ganttExpected,
  ganttFixture,
} from './fixtures/gantt.ts';
export {
  g1HorizonEndMs,
  g1HorizonStartMs,
  g1OrderId,
  g1PlanContext,
} from './fixtures/gantt-context.ts';
export {
  type GanttInventoryFixture,
  g1Inventory,
  ganttInventoryFixture,
} from './fixtures/gantt-inventory.ts';
export {
  type GanttMasterDataFixture,
  g1MasterData,
  ganttMasterDataFixture,
} from './fixtures/gantt-master-data.ts';
export {
  type GanttPagesFixture,
  g1Pages,
  ganttPagesFixture,
  type PlanningRuleValues,
} from './fixtures/gantt-pages.ts';
export {
  type BindingConstraint,
  type BindingConstraintKind,
  earliestStartOf,
  type FloatResult,
  floatOf,
  lastRowOf,
  type RowFloat,
} from './float.ts';
export {
  availabilityOn,
  compareCodeUnits,
  compareRows,
  type JobOrderSpan,
  type JobOrderStatus,
  operationsInSequence,
  type PlanContext,
  type PlanEquipment,
  type PlanJobOrder,
  type PlanOperation,
  type PlanOrder,
  type PlanSettings,
  type Reservation,
  reservationsOn,
  rowsOfOperation,
} from './plan-context.ts';
export {
  type MaterialMovement,
  type MaterialOrder,
  type MaterialStep,
  type MaterialStock,
  type MaterialWarning,
  materialTiming,
  projectMaterial,
  stockQuantity,
  stockUnits,
} from './project-material.ts';
export { lastPieceMinEnd, type Release, releaseOf, releasesForOrder } from './release.ts';
export { releaseBy } from './release-by.ts';
export {
  combineIntoRun,
  type EarlyOrder,
  type RowBefore,
  type Run,
  type RunRefusal,
  type RunResult,
  type SavedSetup,
  type SplitResult,
  splitRun,
} from './run.ts';
export {
  type Bucket,
  isoWeekBuckets,
  monthBuckets,
  productionDayBuckets,
  shiftBuckets,
  shiftBucketsByEquipment,
  shiftWorkload,
  type WorkloadBucket,
  type WorkloadItem,
  workload,
} from './workload.ts';
