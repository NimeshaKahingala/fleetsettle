import {
  add,
  addCalendarMonths,
  monthStart,
  parse,
  ZERO,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type { AccountingPeriodListRow, VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import {
  NO_ENTRIES_YET,
  NO_VEHICLES,
  toKpiTotals,
} from "../../reports/VehicleMonthReportScreen.js";
import { NOT_IN_FLEET, type Figure } from "../compareMonths.js";

/** M-52: the spans the dashboard offers. The address carries the choice. */
export const SPAN_CHOICES = [6, 12] as const;
export type SpanMonths = (typeof SPAN_CHOICES)[number];
export const DEFAULT_SPAN: SpanMonths = 6;

export interface Span {
  /** Oldest first, ending with the month *This month* shows. */
  months: AccountingPeriodListRow[];
  from: BusinessDate;
  to: BusinessDate;
  /** How many months the business has, up to and including that one. */
  recorded: number;
}

/** `periods` as the API lists them, newest first. Undefined when there is no month at all. */
export function spanOf(periods: AccountingPeriodListRow[], length: SpanMonths): Span | undefined {
  const open = periods.findIndex((p) => p.status === "open");
  const upToNow = periods.slice(open === -1 ? 0 : open);
  const months = upToNow.slice(0, length).reverse();
  const first = months[0];
  const last = months.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return {
    months,
    from: first.periodStart as BusinessDate,
    to: last.periodEnd as BusinessDate,
    recorded: upToNow.length,
  };
}

/** One month's report, as its own request left it. */
export type MonthRead =
  | { kind: "pending" }
  | { kind: "error"; error: unknown; retry: () => void }
  | { kind: "ready"; report: VehicleMonthResponse };

export interface TrendMonth {
  period: AccountingPeriodListRow;
  /** Present only once the month has been read. */
  figures?: {
    earned: Figure;
    spent: Figure;
    profit: Figure;
    /** Profit by vehicle id: a value, or why there is none. */
    vehicles: Map<string, Figure>;
    /** Entries that belong to an earlier month and are inside these figures. */
    late: boolean;
  };
  read: MonthRead;
}

export interface Trend {
  months: TrendMonth[];
  vehicles: { vehicleId: string; registration: string }[];
}

/**
 * Every figure is a report's own: the fleet's three are the tiles of "How was
 * this month", by the same sum, and a vehicle's is its row there. A vehicle a
 * month does not list had not joined the fleet by then (GAP-251): an owner's
 * report leaves none out for any other reason.
 */
export function buildTrend(periods: AccountingPeriodListRow[], reads: MonthRead[]): Trend {
  const registrations = new Map<string, string>();
  // Newest month first, so the vehicles stand in the order This month has them.
  for (const read of [...reads].reverse()) {
    if (read.kind !== "ready") continue;
    for (const v of read.report.vehicles) {
      if (!registrations.has(v.vehicleId)) registrations.set(v.vehicleId, v.registration);
    }
  }

  const months = periods.map((period, index): TrendMonth => {
    const read = reads[index] ?? { kind: "pending" };
    if (read.kind !== "ready") return { period, read };
    const { vehicles } = read.report;
    const known = vehicles.some((v) => !v.noEntriesYet);
    const totals = toKpiTotals(vehicles);
    const fleet = (value: Extract<Figure, { value: unknown }>["value"]): Figure =>
      known ? { value } : { missing: vehicles.length === 0 ? NO_VEHICLES : NO_ENTRIES_YET };
    return {
      period,
      read,
      figures: {
        earned: fleet(totals.earnedMinor),
        spent: fleet(totals.costsMinor),
        profit: fleet(totals.profitMinor),
        vehicles: new Map(
          [...registrations.keys()].map((id): [string, Figure] => {
            const row = vehicles.find((v) => v.vehicleId === id);
            if (row === undefined) return [id, { missing: NOT_IN_FLEET }];
            return [
              id,
              row.noEntriesYet ? { missing: NO_ENTRIES_YET } : { value: parse(row.profitMinor) },
            ];
          }),
        ),
        late: vehicles.some((v) => (v.lateFacts ?? []).length > 0),
      },
    };
  });

  return {
    months,
    vehicles: [...registrations].map(([vehicleId, registration]) => ({ vehicleId, registration })),
  };
}

/**
 * Whether late entries from before the span move the months' figures. "How was
 * the year" counts an entry by its own date and so leaves these out. Added up
 * by vehicle and by side, because a charge waived in full is two lines that
 * come to nothing and moves neither panel.
 */
export function lateFromBefore(trend: Trend, from: string): boolean {
  const moved = new Map<string, Minor>();
  for (const { read } of trend.months) {
    if (read.kind !== "ready") continue;
    for (const v of read.report.vehicles) {
      for (const fact of v.lateFacts ?? []) {
        if (fact.belongsToPeriodStart >= from) continue;
        const key = `${v.vehicleId} ${fact.sign}`;
        moved.set(key, add(moved.get(key) ?? ZERO, parse(fact.amountMinor)));
      }
    }
  }
  return [...moved.values()].some((amount) => amount !== 0n);
}

/** Every calendar month a span touches, as the lost-days report names them ("2026-07"). */
export function calendarMonths(from: BusinessDate, to: BusinessDate): string[] {
  const months: string[] = [];
  for (let m = monthStart(from); m <= to; m = addCalendarMonths(m, 1)) months.push(m.slice(0, 7));
  return months;
}
