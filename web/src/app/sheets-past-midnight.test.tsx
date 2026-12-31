import { asBusinessDate, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ReleaseDepositSheet } from "../features/home/ReleaseDepositSheet.js";
import { PostClosureChargeSheet } from "../features/leases/PostClosureChargeSheet.js";
import { WriteOffObligationSheet } from "../features/leases/WriteOffObligationSheet.js";
import { SettleAdvanceSheet } from "../features/people/SettleAdvanceSheet.js";
import { WriteOffBalanceSheet } from "../features/people/WriteOffBalanceSheet.js";
import { WriteOffRecoverySheet } from "../features/people/WriteOffRecoverySheet.js";
import { ChangeDailyLeaseDriverSheet } from "../features/vehicles/ChangeDailyLeaseDriverSheet.js";
import { ChangeVehicleArrangementSheet } from "../features/vehicles/ChangeVehicleArrangementSheet.js";
import { MarkVehicleUnavailableSheet } from "../features/vehicles/MarkVehicleUnavailableSheet.js";
import { SkipDailyLeaseDaySheet } from "../features/vehicles/SkipDailyLeaseDaySheet.js";
import { BusinessClock } from "../lib/useBusinessToday.js";
import { dailyLeaseRow } from "../test/dailyLeases.js";
import { renderWithProviders } from "../test/renderWithProviders.js";

const OLD = asBusinessDate("2026-12-31");
const NEW = asBusinessDate("2027-01-01");
const party = { type: "driver", id: "d1" } as const;
const five = 500n as Minor;
const due: LeaseObligationRow = {
  id: "o1",
  kind: "rent",
  dueOn: "2026-12-12",
  effectiveDueOn: "2026-12-12",
  amountMinor: "500",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
};

/** The sheets that fill themselves in from today, and would do it again, over what was typed, when it changed. */
const SHEETS: Record<
  string,
  (p: { open: boolean; onOpenChange: () => void; today: BusinessDate }) => React.ReactElement
> = {
  ReleaseDepositSheet: (p) => <ReleaseDepositSheet {...p} depositId="dep1" heldMinor={five} />,
  PostClosureChargeSheet: (p) => (
    <PostClosureChargeSheet
      {...p}
      source={{ type: "lease", id: "l1" }}
      customerId="c1"
      vehicleId="v1"
    />
  ),
  WriteOffObligationSheet: (p) => (
    <WriteOffObligationSheet
      {...p}
      leaseId="l1"
      customerId="c1"
      vehicleId="v1"
      due={due}
      outstandingMinor={five}
    />
  ),
  SettleAdvanceSheet: (p) => (
    <SettleAdvanceSheet
      {...p}
      driverId="d1"
      advance={{ id: "a1", amountMinor: "500", issuedOn: OLD, status: "open" }}
    />
  ),
  WriteOffBalanceSheet: (p) => <WriteOffBalanceSheet {...p} party={party} />,
  WriteOffRecoverySheet: (p) => <WriteOffRecoverySheet {...p} writeOffId="w1" party={party} />,
  ChangeDailyLeaseDriverSheet: (p) => (
    <ChangeDailyLeaseDriverSheet
      {...p}
      vehicleId="v1"
      dailyLeases={[dailyLeaseRow("dl1", "2026-06-01", null)]}
    />
  ),
  ChangeVehicleArrangementSheet: (p) => (
    <ChangeVehicleArrangementSheet {...p} vehicleId="v1" currentArrangement="B" />
  ),
  MarkVehicleUnavailableSheet: (p) => <MarkVehicleUnavailableSheet {...p} vehicleId="v1" />,
  SkipDailyLeaseDaySheet: (p) => (
    <SkipDailyLeaseDaySheet
      {...p}
      vehicleId="v1"
      dailyLeases={[dailyLeaseRow("dl1", "2026-06-01", null)]}
    />
  ),
};

const date = () => screen.getByLabelText(/opens a date picker$/);

test.each(Object.keys(SHEETS))(
  "M-58: %s open across midnight keeps its date; opened again it has the new one",
  (name) => {
    const sheet = (open: boolean, today: BusinessDate) =>
      SHEETS[name]?.({ open, onOpenChange: vi.fn(), today }) ?? <></>;
    const get = vi.fn(() => Promise.resolve([])) as never;
    const { rerender } = renderWithProviders(sheet(true, OLD), { get });
    expect(date()).toHaveValue(OLD);
    rerender(sheet(true, NEW));
    expect(date()).toHaveValue(OLD);
    rerender(sheet(false, NEW));
    rerender(sheet(true, NEW));
    expect(date()).toHaveValue(NEW);
  },
);

test.each(Object.keys(SHEETS))(
  "M-58: %s opened by the first tap after midnight, from a screen still on the old day, has the new date",
  (name) => {
    const sheet = (open: boolean) => (
      <BusinessClock.Provider value={() => NEW}>
        {SHEETS[name]?.({ open, onOpenChange: vi.fn(), today: OLD })}
      </BusinessClock.Provider>
    );
    const get = vi.fn(() => Promise.resolve([])) as never;
    const { rerender } = renderWithProviders(sheet(false), { get });
    rerender(sheet(true));
    expect(date()).toHaveValue(NEW);
  },
);
