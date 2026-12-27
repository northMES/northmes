// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The planned duration formula of ADR 0027 (plan 07, Planned duration): working seconds from a
// quantity and the rates frozen on the job order. One function gives the run time, the send-ahead
// release, the remaining work and the backward share bound, so the preview and the server agree.

/** The rates frozen on a job order or carried by an operation (ADR 0027). */
export interface Rates {
  readonly cycleSeconds: number;
  readonly cycleTimeEntry?: {
    readonly value: number;
    readonly unit: 'SECOND' | 'MINUTE' | 'PIECES_PER_HOUR' | 'PIECES_PER_MINUTE';
  };
  readonly piecesPerCycle: number;
  readonly cyclesPerPiece: number;
  /** The divisor of the run time, the OEE target by default, in (0, 2]. */
  readonly planningFactor: number;
  readonly retoolSeconds: number;
  readonly fixedSeconds: number;
}

/** Retool plus fixed time, never divided by the planning factor. */
export function setupSeconds(rates: Rates): number {
  return rates.retoolSeconds + rates.fixedSeconds;
}

type Decimal = number | string;
type RunRates = Omit<Rates, 'cyclesPerPiece' | 'piecesPerCycle'> & {
  readonly cyclesPerPiece: Decimal;
  readonly piecesPerCycle: Decimal;
};

// Postgres counts arrive as decimal text. Numeric entries can also use exponent notation.
function fraction(value: Decimal): readonly [bigint, bigint] {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return [BigInt(value), 1n];
  const [digits = '', exponent = '0'] = String(value).split('e');
  const [whole = '', part = ''] = digits.split('.');
  const places = part.length - Number(exponent);
  if (!Number.isInteger(places) || Math.abs(places) > 350) throw new RangeError('Invalid rate');
  const n = BigInt(whole + part);
  return places < 0 ? [n * 10n ** BigInt(-places), 1n] : [n, 10n ** BigInt(places)];
}

function ceiling(n: bigint, d: bigint) {
  return (n + d - 1n) / d;
}

function wholeCycles(quantity: Decimal, rates: RunRates) {
  const [q, qs] = fraction(quantity);
  const [cycles, cs] = fraction(rates.cyclesPerPiece);
  const [pieces, ps] = fraction(rates.piecesPerCycle);
  return ceiling(q * cycles * ps, qs * cs * pieces);
}

/** A partial cycle rounds up, because a piece exists when its cycle completes. */
export function cyclesFor(quantity: Decimal, rates: RunRates): number {
  return Number(wholeCycles(quantity, rates));
}

function secondsForCycles(cycles: bigint, rates: RunRates) {
  const entry = rates.cycleTimeEntry;
  const [n, d] = fraction(entry?.value ?? rates.cycleSeconds);
  const [factor, scale] = fraction(rates.planningFactor);
  const unit = entry?.unit;
  const reciprocal = unit === 'PIECES_PER_HOUR' || unit === 'PIECES_PER_MINUTE';
  const seconds =
    unit === 'PIECES_PER_HOUR'
      ? 3600n
      : unit === 'MINUTE' || unit === 'PIECES_PER_MINUTE'
        ? 60n
        : 1n;
  return Number(
    ceiling(cycles * seconds * scale * (reciprocal ? d : n), factor * (reciprocal ? n : d)),
  );
}

/** The run seconds of a quantity: whole cycles times the cycle time over the planning factor, to the whole second. */
export function runSecondsFor(quantity: Decimal, rates: RunRates): number {
  return secondsForCycles(wholeCycles(quantity, rates), rates);
}

/** The seconds of one cycle of the run, the last-piece rule's unit. */
export function oneCycleSeconds(rates: Rates): number {
  return secondsForCycles(1n, rates);
}

/** Setup plus run: the working seconds a job order is laid over its machine's availability for. */
export function plannedSeconds(quantity: number, rates: Rates): number {
  return setupSeconds(rates) + runSecondsFor(quantity, rates);
}
