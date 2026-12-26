import type {
  AgeingResponse,
  CashPositionResponse,
  DistributableCashResponse,
  LostDaysResponse,
  ReceivablesResponse,
  VehicleMonthResponse,
  VehicleYearResponse,
} from "@fleetsettle/shared/schemas";

/**
 * Fourteen months, December 2026 open (M-52). One car joined in September,
 * another has no entries at all, October has a late entry from before the
 * six-month span, and September made a loss. Fixed dates throughout: only the
 * ageing report follows the clock, and its answer here does not.
 */
const month = (year: number, m: number) => `${year.toString()}-${m.toString().padStart(2, "0")}`;
const LAST_DAY = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Newest first, as the API lists them. */
export const PERIODS = Array.from({ length: 14 }, (_, back) => {
  const index = 2026 * 12 + 11 - back;
  const ym = month(Math.floor(index / 12), (index % 12) + 1);
  const lastDay = LAST_DAY[index % 12] ?? 30;
  return {
    id: `p-${ym}`,
    periodStart: `${ym}-01`,
    periodEnd: `${ym}-${lastDay.toString()}`,
    status: back === 0 ? "open" : "closed",
    closedAt: back === 0 ? null : `${ym}-${lastDay.toString()}T18:00:00Z`,
  };
});

type Row = VehicleMonthResponse["vehicles"][number];

function row(vehicleId: string, registration: string, earned: bigint, spent: bigint): Row {
  const profit = earned - spent;
  const half = (profit / 2n).toString();
  return {
    vehicleId,
    registration,
    earnedMinor: earned.toString(),
    costsMinor: spent.toString(),
    profitMinor: profit.toString(),
    ownerShares: [
      { userId: "u1", displayName: "Nimal", shareBp: 5000, profitShareMinor: half },
      { userId: "u2", displayName: "Ruwan", shareBp: 5000, profitShareMinor: half },
    ],
    lateFacts: [],
    noEntriesYet: false,
  };
}

export function monthReport(periodId: string): VehicleMonthResponse {
  const period = PERIODS.find((p) => p.id === periodId);
  if (period === undefined) throw new Error(`no such period: ${periodId}`);
  const start = period.periodStart;
  const step = BigInt(PERIODS.length - PERIODS.indexOf(period));
  // September's repair costs more than the bus earned.
  const repair = start === "2026-09-01" ? 21000000n : 0n;
  const bus = row("v1", "NB-1234", 15000000n + step * 200000n, 4000000n + repair);
  if (start === "2026-10-01") {
    bus.lateFacts = [
      {
        id: "late-may",
        line: "entry",
        label: "Repairs",
        amountMinor: "1850000",
        sign: "cost",
        belongsToPeriodStart: "2026-05-01",
      },
    ];
  }
  const vehicles = [bus];
  if (start >= "2026-09-01") {
    // A real zero in October: in the fleet, and nothing earned or spent.
    const zero = start === "2026-10-01";
    vehicles.push(row("v2", "KL-4521", zero ? 0n : 7000000n, zero ? 0n : 820000n));
  }
  if (period.status === "open") {
    vehicles.push({ ...row("v3", "KP-8890", 0n, 0n), noEntriesYet: true });
  }
  return { period, vehicles };
}

export const YEAR: Omit<VehicleYearResponse, "from" | "to"> = {
  vehicles: [
    row("v2", "KL-4521", 21000000n, 2460000n),
    row("v1", "NB-1234", 103500000n, 43150000n),
    { ...row("v3", "KP-8890", 0n, 0n), noEntriesYet: true },
  ],
  overheadsMinor: "5640000",
};

const party = (
  partyType: "customer" | "driver",
  partyId: string,
  partyName: string | null,
  outstandingMinor: string,
) => ({ partyType, partyId, partyName, outstandingMinor });

export const RECEIVABLES: ReceivablesResponse = [
  { ...party("customer", "c1", "Nimal Perera", "12000000"), oldestDueOn: "2026-11-12" },
  { ...party("customer", "c2", "Lanka Tours", "4500050"), oldestDueOn: "2026-09-30" },
  { ...party("driver", "d1", "Sunil Fernando", "900000"), oldestDueOn: "2026-08-02" },
  { ...party("driver", "d2", null, "300000"), oldestDueOn: "2026-10-15" },
  { ...party("customer", "c3", "City School", "250000"), oldestDueOn: "2026-12-20" },
  { ...party("customer", "c4", "Asha Silva", "150000"), oldestDueOn: "2026-12-22" },
];

export const AGEING: AgeingResponse = [
  { ...party("customer", "c2", "Lanka Tours", "1500050"), bucket: "current" },
  { ...party("customer", "c2", "Lanka Tours", "3000000"), bucket: "61-90" },
  { ...party("customer", "c1", "Nimal Perera", "12000000"), bucket: "1-30" },
  { ...party("driver", "d1", "Sunil Fernando", "900000"), bucket: "over-90" },
  { ...party("driver", "d2", null, "300000"), bucket: "61-90" },
  { ...party("customer", "c3", "City School", "250000"), bucket: "current" },
  { ...party("customer", "c4", "Asha Silva", "150000"), bucket: "current" },
];

export const CASH: CashPositionResponse = {
  partners: [
    { userId: "u1", displayName: "Nimal", heldMinor: "3850000" },
    { userId: "u2", displayName: "Ruwan", heldMinor: "12400000" },
  ],
  depositsHeldMinor: "5000000",
  banked: [{ destination: "Commercial Bank", heldMinor: "45000000" }],
  driverAdvances: [{ driverId: "d1", driverName: "Sunil Fernando", outstandingMinor: "750000" }],
};

export const TAKE_OUT: DistributableCashResponse = {
  cashOnHandMinor: "56250000",
  depositsHeldMinor: "5000000",
  loanInstalmentsDueMinor: "9600000",
  distributableMinor: "41650000",
};

const lost = (driverId: string, driverName: string | null, lostDays: number, ran: number) => ({
  driverId,
  driverName,
  lost: lostDays,
  ran,
  leaseEligible: lostDays + ran,
  lostValueMinor: `${(lostDays * 7500).toString()}00`,
});

/** August has no daily-lease days; November lost none, which is a different thing. */
export const LOST_DAYS: LostDaysResponse = {
  byWeekday: [
    { ...lost("d1", "Sunil Fernando", 5, 60), weekday: 5 },
    { ...lost("d1", "Sunil Fernando", 2, 40), weekday: 1 },
    { ...lost("d2", null, 9, 12), weekday: 5 },
  ],
  byMonth: [
    { ...lost("d1", "Sunil Fernando", 3, 20), month: "2026-07" },
    { ...lost("d1", "Sunil Fernando", 4, 20), month: "2026-09" },
    { ...lost("d2", null, 4, 6), month: "2026-09" },
    { ...lost("d2", null, 5, 6), month: "2026-10" },
    { ...lost("d1", "Sunil Fernando", 0, 26), month: "2026-11" },
    { ...lost("d1", "Sunil Fernando", 0, 34), month: "2026-12" },
  ],
  byReason: [
    {
      driverId: "d1",
      driverName: "Sunil Fernando",
      reason: "breakdown",
      lost: 7,
      lostValueMinor: "5250000",
    },
    {
      driverId: "d2",
      driverName: null,
      reason: "driver_day_off",
      lost: 9,
      lostValueMinor: "6750000",
    },
  ],
};
