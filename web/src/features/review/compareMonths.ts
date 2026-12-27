import {
  ZERO,
  add,
  divideHalfUp,
  format,
  negate,
  parse,
  subtract,
  type Minor,
} from "@fleetsettle/shared";
import type { LateFactLine, VehicleMonthRow } from "@fleetsettle/shared/schemas";

/**
 * M-49: the arithmetic behind "this month beside last month". Everything
 * here is `bigint` from the wire to the last line, including the bar
 * geometry, so there is no point at which money becomes a `number`.
 */

/** A figure, or the reason there isn't one — never a zero standing in for the second (W-56). */
export type Figure = { value: Minor } | { missing: string };

export interface Measure {
  key: "earned" | "spent" | "profit" | "share" | "overheads";
  label: string;
  current: Figure;
  /** Absent only while last month is loading or has failed to load, which the screen says once, itself (§11.4: a failed read is not a "not available"). */
  previous?: Figure;
}

export interface VehicleComparison {
  vehicleId: string;
  registration: string;
  measures: Measure[];
  previousLateFacts: LateFactLine[];
}

/** Last month's vehicles, or the reason there are none to compare with. `undefined`: not read (yet). */
export type PreviousMonth = { vehicles: VehicleMonthRow[] } | { missing: string } | undefined;

/** This signed-in user's own share of one period's combined profit — the sum of every vehicle's own `ownerShares` row matching `userId`, zero if they hold no share anywhere this period. */
export function computeMyShare(vehicles: VehicleMonthRow[], userId: string): Minor {
  let total = ZERO;
  for (const v of vehicles) {
    const mine = v.ownerShares.find((s) => s.userId === userId);
    if (mine !== undefined) total = add(total, parse(mine.profitShareMinor));
  }
  return total;
}

function sum(vehicles: VehicleMonthRow[], pick: (v: VehicleMonthRow) => string): Minor {
  return vehicles.reduce((total, v) => add(total, parse(pick(v))), ZERO);
}

/**
 * A total over a different set of vehicles is not the same total a month
 * apart. This is asked only of a reader who does not see the whole fleet: a
 * manager whose set of shared vehicles changed, who has no link to this
 * screen but can type its address. An owner's total is the business's own in
 * both months, and a vehicle that joined since added nothing to the earlier
 * one (GAP-251), so the two always compare.
 */
function sameVehicles(a: VehicleMonthRow[], b: VehicleMonthRow[]): boolean {
  const ids = new Set(a.map((v) => v.vehicleId));
  return a.length === b.length && b.every((v) => ids.has(v.vehicleId));
}

const NO_SHARE = "no share held";
const NO_ENTRIES = "no entries yet";
/** No vehicle listed at all: none had joined, or none was shared with this manager. */
const NO_VEHICLES = "no vehicles";
/** The owner's rule for a month before a vehicle's first entry (GAP-251). */
export const NOT_IN_FLEET = "not in the fleet yet";
/** For a manager the vehicle may only not have been shared that month. */
const NOT_REPORTED = "not in that month's report";

type FourFigures = Record<"earned" | "spent" | "profit" | "share", Figure>;

function allMissing(missing: string): FourFigures {
  return {
    earned: { missing },
    spent: { missing },
    profit: { missing },
    share: { missing },
  };
}

function figuresFor(vehicles: VehicleMonthRow[], userId: string): FourFigures {
  const recorded = vehicles.filter((v) => !v.noEntriesYet);
  if (recorded.length === 0) return allMissing(vehicles.length === 0 ? NO_VEHICLES : NO_ENTRIES);
  const holdsShare = (list: VehicleMonthRow[]) =>
    list.some((v) => v.ownerShares.some((s) => s.userId === userId));
  return {
    earned: { value: sum(recorded, (v) => v.earnedMinor) },
    spent: { value: sum(recorded, (v) => v.costsMinor) },
    profit: { value: sum(recorded, (v) => v.profitMinor) },
    share: holdsShare(recorded)
      ? { value: computeMyShare(recorded, userId) }
      : { missing: holdsShare(vehicles) ? NO_ENTRIES : NO_SHARE },
  };
}

function toMeasures(current: FourFigures, previous: FourFigures | undefined): Measure[] {
  const measure = (key: keyof FourFigures, label: string): Measure => ({
    key,
    label,
    current: current[key],
    ...(previous !== undefined ? { previous: previous[key] } : {}),
  });
  return [
    measure("earned", "Earned"),
    measure("spent", "Spent"),
    measure("profit", "Profit"),
    measure("share", "My share"),
  ];
}

/**
 * One entry per vehicle in **either** month, this month's order first. A
 * vehicle only last month knew about keeps its entry with this month not
 * available: dropping it would make the rest look like the whole fleet.
 *
 * `wholeFleet`: the reader sees every vehicle of the business, so one missing
 * from last month can only be one that had not joined it.
 */
export function compareVehicles(
  current: VehicleMonthRow[],
  previous: PreviousMonth,
  userId: string,
  wholeFleet = true,
): VehicleComparison[] {
  const before = previous !== undefined && "vehicles" in previous ? previous.vehicles : [];
  const currentIds = new Set(current.map((v) => v.vehicleId));

  const previousFigures = (match: VehicleMonthRow | undefined): FourFigures | undefined => {
    if (previous === undefined) return undefined;
    if ("missing" in previous) return allMissing(previous.missing);
    return match !== undefined
      ? figuresFor([match], userId)
      : allMissing(wholeFleet ? NOT_IN_FLEET : NOT_REPORTED);
  };

  return [
    ...current.map((v) => {
      const match = before.find((p) => p.vehicleId === v.vehicleId);
      return {
        vehicleId: v.vehicleId,
        registration: v.registration,
        measures: toMeasures(figuresFor([v], userId), previousFigures(match)),
        previousLateFacts: match?.lateFacts ?? [],
      };
    }),
    ...before
      .filter((v) => !currentIds.has(v.vehicleId))
      .map((v) => ({
        vehicleId: v.vehicleId,
        registration: v.registration,
        measures: toMeasures(allMissing(NOT_REPORTED), figuresFor([v], userId)),
        previousLateFacts: v.lateFacts ?? [],
      })),
  ];
}

export function compareTotals(
  current: VehicleMonthRow[],
  previous: PreviousMonth,
  userId: string,
  wholeFleet = true,
): Measure[] {
  let before: FourFigures | undefined;
  if (previous !== undefined) {
    if ("missing" in previous) before = allMissing(previous.missing);
    else if (wholeFleet || sameVehicles(current, previous.vehicles))
      before = figuresFor(previous.vehicles, userId);
    else before = allMissing("different vehicles that month");
  }
  return toMeasures(figuresFor(current, userId), before);
}

export interface Change {
  direction: "up" | "down" | "same";
  /** Always positive; `direction` carries the sign. */
  amount: Minor;
  /** Whole percent, rounded half-up; `null` when last month was zero, which nothing is a percentage of. */
  percent: string | null;
}

export function changeBetween(current: Minor, previous: Minor): Change {
  const difference = subtract(current, previous);
  const amount = difference < 0n ? negate(difference) : difference;
  const base = previous < 0n ? negate(previous) : previous;

  let percent: string | null = null;
  if (base !== 0n) {
    const whole = divideHalfUp(amount * 100n, base);
    // "0%" beside a figure that moved would deny that it moved.
    percent = whole === 0n && amount !== 0n ? "under 1%" : `${whole.toString()}%`;
  }
  return {
    direction: difference > 0n ? "up" : difference < 0n ? "down" : "same",
    amount,
    percent,
  };
}

/** Lowest and highest value drawn, always spanning zero so every bar starts from the same line. */
export interface Scale {
  low: bigint;
  high: bigint;
}

export function scaleOver(values: bigint[]): Scale {
  return values.reduce<Scale>(
    (scale, v) => ({
      low: v < scale.low ? v : scale.low,
      high: v > scale.high ? v : scale.high,
    }),
    { low: 0n, high: 0n },
  );
}

/**
 * What sibling panels must agree on for their bars to be comparable. The
 * scale alone is not enough: a bar shares its line with a printed amount, so
 * unless every line reserves the same room for that amount, the same money
 * draws a longer bar beside a shorter figure.
 */
export interface Axis {
  scale: Scale;
  /** M-16: one figure with cents puts them on every figure. */
  cents: boolean;
  /** A CSS width that holds the longest amount on the axis. */
  amountWidth: string;
}

export function axisOver(values: Minor[]): Axis {
  const cents = values.some((v) => v % 100n !== 0n);
  const characters = values.map((v) => `${v < 0n ? "loss " : ""}Rs ${format(v, { cents })}`.length);
  return {
    scale: scaleOver(values),
    cents,
    amountWidth: `${Math.max(0, ...characters).toString()}ch`,
  };
}

export function axisForMeasures(measures: Measure[]): Axis {
  return axisOver(
    measures
      .flatMap((m) => [m.current, m.previous])
      .flatMap((f) => (f !== undefined && "value" in f ? [f.value] : [])),
  );
}

const HUNDREDTHS_OF_A_PERCENT = 10_000n;

/** CSS lengths for one bar. The division happens in CSS, on a ratio, so no money value is ever converted. */
export function barGeometry(value: bigint, { low, high }: Scale) {
  const span = high - low;
  const at = (point: bigint) =>
    span === 0n ? 0n : divideHalfUp((point - low) * HUNDREDTHS_OF_A_PERCENT, span);
  const css = (hundredths: bigint) => `calc(${hundredths.toString()}% / 100)`;
  const zero = at(0n);
  const end = at(value);
  return {
    zero: css(zero),
    length: css(value < 0n ? zero - end : end - zero),
  };
}
