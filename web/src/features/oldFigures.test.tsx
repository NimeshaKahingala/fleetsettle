import { asBusinessDate, parse } from "@fleetsettle/shared";
import type { VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { onlineManager, useQuery, type QueryKey } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AppShell } from "../design/primitives/AppShell.js";
import { Dialog, DialogConfirmFooter } from "../design/primitives/Dialog.js";
import { Sheet } from "../design/primitives/Sheet.js";
import { ARRANGEMENT_LABEL } from "../lib/arrangementLabel.js";
import { useQueryState } from "../lib/useQueryState.js";
import { enterMoney, openLoan } from "../test/loanFixtures.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
import { PartnerSetupScreen } from "./cash/PartnerSetupScreen.js";
import { MembersScreen } from "./members/MembersScreen.js";
import { CancelRentalSection } from "./leases/CancelRentalSection.js";
import { DepositMovementSheet } from "./people/DepositMovementSheet.js";
import { RecordLoanPaymentSheet } from "./vehicles/RecordLoanPaymentSheet.js";
import { UsersListScreen } from "./admin/UsersListScreen.js";
import { SomethingElseSheet } from "./daily/SomethingElseSheet.js";
import { DepositReleasesScreen } from "./home/DepositReleasesScreen.js";
import { RecoveryReceivedSheet } from "./incidents/RecoveryReceivedSheet.js";
import { SettleInsuranceClaimSheet } from "./incidents/SettleInsuranceClaimSheet.js";
import { RenewLeaseSheet } from "./leases/RenewLeaseSheet.js";
import { WriteOffObligationSheet } from "./leases/WriteOffObligationSheet.js";
import { DriverStatementScreen } from "./people/DriverStatementScreen.js";
import { EditCustomerSheet } from "./people/EditCustomerSheet.js";
import { EditDriverSheet } from "./people/EditDriverSheet.js";
import { RecordExpenseSheet } from "./costs/RecordExpenseSheet.js";
import { CorrectPaymentSheet } from "./period/CorrectPaymentSheet.js";
import { CloseMonthScreen } from "./period/CloseMonthScreen.js";
import { VehicleMonthReportScreen } from "./reports/VehicleMonthReportScreen.js";
import { BusinessSettingsScreen } from "./settings/BusinessSettingsScreen.js";
import { BookTripScreen } from "./trips/BookTripScreen.js";
import { VehicleOverviewScreen } from "./vehicles/VehicleOverviewScreen.js";
import { EditVehicleSheet } from "./vehicles/EditVehicleSheet.js";
import { ChangeVehicleArrangementSheet } from "./vehicles/ChangeVehicleArrangementSheet.js";
import { RenewVehicleDocumentSheet } from "./vehicles/RenewVehicleDocumentSheet.js";
import { SettleVehicleLoanSheet } from "./vehicles/SettleVehicleLoanSheet.js";
import { SetServiceIntervalSheet } from "./vehicles/SetServiceIntervalSheet.js";
import { StartLeaseScreen } from "./vehicles/StartLeaseScreen.js";

/**
 * M-28 (GAP-321): a form that fills in, shows or sends a figure from a read may
 * not be saved while that read is old, and once it has been read again what it
 * filled in is the new figure.
 */
const today = asBusinessDate("2026-08-10");
const down = () => Promise.reject<never>(new TypeError("Failed to fetch"));
const BEFORE_SAVING = /Try again before saving\.$/;
const none = () => undefined;

/** Any record, given to the sheet as the screen behind it would. */
type Rec = Record<string, unknown>;
let read: () => Promise<Rec>;

let readOther: () => Promise<Rec>;

/** The record, and beside it a read the form does not use, under a name that starts the same. */
function Behind({
  from,
  children,
}: {
  from: QueryKey;
  children: (record: Rec) => React.ReactNode;
}) {
  const state = useQueryState(useQuery({ queryKey: from, queryFn: () => read() }));
  useQuery({ queryKey: otherThan(from), queryFn: () => readOther() });
  return state.kind === "ready" ? children(state.data) : null;
}
const otherThan = (key: QueryKey): QueryKey => [...key, "other"];

const DUE = {
  id: "44444444-4444-4444-8444-444444444444",
  kind: "daily_lease",
  dueOn: "2026-08-01",
  effectiveDueOn: "2026-08-01",
  amountMinor: "750000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
};

/** Only the fields the sheet under test reads. */
const partOf = <T,>(fields: object) => fields as T;
const money = (value: unknown) => parse(value as string);

interface Case {
  name: string;
  /** The read its figure comes from, and the only one that holds it. */
  from: QueryKey;
  sheet: (record: Rec) => React.ReactNode;
  was: Rec;
  now: Rec;
  save: string;
  /** Something the save needs besides. */
  first?: () => unknown;
  sends: Rec;
  /** What it says the figure was, once it has changed. */
  before?: string;
}

const CASES: Case[] = [
  {
    name: "Mark received",
    from: ["incident", "i1"],
    sheet: (r) => (
      <RecoveryReceivedSheet
        open
        onOpenChange={none}
        incidentId="i1"
        recoveryId="r1"
        agreedAmountMinor={money("1000000")}
        receivedAmountMinor={money(r["received"])}
        today={today}
        onRecorded={none}
      />
    ),
    was: { received: "200000" },
    now: { received: "300000" },
    save: "Save",
    sends: { receivedAmountMinor: "300000" },
    before: "Rs 2,000",
  },
  {
    name: "Settle insurance claim",
    from: ["incident", "i1"],
    sheet: (r) => (
      <SettleInsuranceClaimSheet
        open
        onOpenChange={none}
        incidentId="i1"
        claimId="c1"
        claimedAmountMinor={money("1000000")}
        excessBorneMinor={money("0")}
        receivedAmountMinor={money(r["received"])}
        today={today}
        onSettled={none}
      />
    ),
    was: { received: "200000" },
    now: { received: "300000" },
    save: "Save",
    sends: { receivedAmountMinor: "300000" },
    before: "Rs 2,000",
  },
  {
    name: "Renew",
    from: ["lease", "l1"],
    sheet: (r) => (
      <RenewLeaseSheet open onOpenChange={none} leaseId="l1" currentRentMinor={money(r["rent"])} />
    ),
    was: { rent: "8000000" },
    now: { rent: "9000000" },
    save: "Save new terms",
    sends: { rentAmountMinor: "9000000" },
    before: "Rs 80,000",
  },
  {
    name: "Write off",
    from: ["lease", "l1", "obligation"],
    sheet: (r) => (
      <WriteOffObligationSheet
        open
        onOpenChange={none}
        leaseId="l1"
        customerId="c1"
        vehicleId="v1"
        due={partOf({ id: "o1" })}
        outstandingMinor={money(r["owed"])}
        today={today}
      />
    ),
    was: { owed: "500000" },
    now: { owed: "200000" },
    save: "Write off",
    first: () => fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Left" } }),
    sends: { amountMinor: "200000", reason: "Left" },
    before: "Rs 5,000",
  },
  {
    name: "Service interval",
    from: ["vehicle", "v1"],
    sheet: (r) => (
      <SetServiceIntervalSheet
        open
        onOpenChange={none}
        vehicleId="v1"
        currentServiceIntervalKm={r["km"] as number}
      />
    ),
    was: { km: 5000 },
    now: { km: 7500 },
    save: "Save service interval",
    sends: { serviceIntervalKm: 7500 },
    before: "5000",
  },
  {
    name: "Renew paperwork",
    from: ["vehicle", "v1", "document"],
    sheet: (r) => (
      <RenewVehicleDocumentSheet
        open
        onOpenChange={none}
        vehicleId="v1"
        today={today}
        initialDocument={r as never}
      />
    ),
    was: { docType: "insurance", expiryDate: "2026-09-01", reference: "A" },
    now: { docType: "insurance", expiryDate: "2027-09-01", reference: "B" },
    save: "Save paperwork",
    sends: { expiryDate: "2027-09-01", reference: "B" },
    before: "1 Sept 2026",
  },
  {
    name: "Change arrangement",
    from: ["vehicle", "v1"],
    sheet: (r) => (
      <ChangeVehicleArrangementSheet
        open
        onOpenChange={none}
        vehicleId="v1"
        currentArrangement={r["arrangement"] as "A"}
        today={today}
      />
    ),
    was: { arrangement: "A" },
    now: { arrangement: "B" },
    save: "Change arrangement",
    sends: { arrangement: "A" },
    before: ARRANGEMENT_LABEL["B"] as string,
  },
  {
    name: "Settle and close",
    from: ["vehicle", "v1", "loan"],
    sheet: (r) => (
      <SettleVehicleLoanSheet
        open
        onOpenChange={none}
        vehicleId="v1"
        loan={partOf(r)}
        today={today}
      />
    ),
    was: { ...openLoan, remainingToPayMinor: "700000" },
    now: { ...openLoan, remainingToPayMinor: "600000" },
    save: "Settle and close",
    first: () => enterMoney(userEvent.setup(), "Figure the lender quoted", "5"),
    sends: { settlementAmountMinor: "5", expectedRemainingMinor: "600000" },
  },
  {
    name: "Correct this payment",
    from: ["payment"],
    sheet: (r) => (
      <CorrectPaymentSheet
        open
        onOpenChange={none}
        payment={partOf(r)}
        today={today}
        onCorrected={none}
      />
    ),
    was: { id: "p1", amountMinor: "700000" },
    now: { id: "p1", amountMinor: "600000" },
    save: "Correct payment",
    first: async () => {
      fireEvent.input(screen.getByLabelText(/Reason/), { target: { value: "short" } });
      fireEvent.click(screen.getByRole("button", { name: "We absorb it" }));
      await enterMoney(userEvent.setup(), "Difference", "5");
    },
    sends: { differenceMinor: "5" },
  },
  {
    name: "Edit expense",
    from: ["trip", "t1", "expense"],
    sheet: (r) => (
      <RecordExpenseSheet
        open
        onOpenChange={none}
        today={today}
        vehicleId="v1"
        editing={partOf({
          id: "e1",
          category: "tolls",
          spentOn: "2026-08-01",
          note: null,
          borneBy: "us",
          borneByDriverId: null,
          borneByCustomerId: null,
          paidByUserId: null,
          litres: null,
          odometerReadingKm: null,
          odometerReadingSource: null,
          ...r,
        })}
        editingFrom={["trip", "t1", "expense"]}
        onRecorded={none}
      />
    ),
    was: { amountMinor: "700000" },
    now: { amountMinor: "700000" },
    save: "Save changes",
    first: () => {
      fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "wrong day" } });
    },
    sends: { amountMinor: "700000" },
  },
];

/** The one detail typed is sent; the other, changed elsewhere meanwhile, is not sent back as it was. */
const EDITS: Case[] = [
  {
    name: "Edit driver details",
    from: ["driver", "d1"],
    sheet: (r) => <EditDriverSheet open onOpenChange={none} driver={r as never} today={today} />,
    was: {
      id: "d1",
      name: "Sunil",
      mobile: "0771111111",
      driverDayFeeMinor: "100000",
      driverTripFeeMinor: null,
      licenceExpiry: null,
      nic: null,
      licenceNo: null,
    },
    now: {
      id: "d1",
      name: "Sunil",
      mobile: "0772222222",
      driverDayFeeMinor: "120000",
      driverTripFeeMinor: null,
      licenceExpiry: null,
      nic: null,
      licenceNo: null,
    },
    save: "Save driver details",
    first: () => fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Sunil P" } }),
    sends: { name: "Sunil P" },
  },
  {
    name: "Edit customer details",
    from: ["customer", "c1"],
    sheet: (r) => <EditCustomerSheet open onOpenChange={none} customer={r as never} />,
    was: {
      id: "c1",
      customerType: "person",
      name: "Nimal",
      mobile: "0771111111",
      address: null,
      nic: "1",
      registrationNo: null,
      contactPerson: null,
    },
    now: {
      id: "c1",
      customerType: "person",
      name: "Nimal",
      mobile: "0772222222",
      address: null,
      nic: "1",
      registrationNo: null,
      contactPerson: null,
    },
    save: "Save customer details",
    first: () => fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Nimal S" } }),
    sends: { name: "Nimal S" },
  },
  {
    name: "Edit vehicle details",
    from: ["vehicle", "v1"],
    sheet: (r) => <EditVehicleSheet open onOpenChange={none} vehicle={r as never} />,
    was: { id: "v1", registration: "NB-1", vehicleType: "Bus" },
    now: { id: "v1", registration: "NB-1", vehicleType: "Car" },
    save: "Save vehicle details",
    first: () =>
      fireEvent.input(screen.getByLabelText("Registration"), { target: { value: "NB-2" } }),
    sends: { registration: "NB-2" },
  },
];

beforeEach(() => {
  window.history.pushState(null, "", "/");
  readOther = () => Promise.resolve({});
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

const wasOnce = (before: string) => `Changed since you opened this: was ${before}.`;
const never = () => new Promise<never>(none);
const seconds = (n: number) => act(() => vi.advanceTimersByTimeAsync(n * 1000));

/** The form open and filled in, over a read that worked. Its clock is ours, and runs. */
async function opened({ name, from, sheet, was, save, first }: Case) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });
  const bodies: unknown[] = [];
  const write = vi.fn((_path: string, body: unknown) => {
    bodies.push(body);
    return down();
  });
  const get = vi.fn((path: string) =>
    Promise.resolve(path.startsWith("/api/audit-log") ? { entries: [] } : []),
  );
  read = () => Promise.resolve(was);
  const { queryClient } = renderWithProviders(
    <AppShell shell="operate">
      <Behind from={from}>{sheet}</Behind>
    </AppShell>,
    { get: get as never, post: write, patch: write, put: write },
  );
  const dialog = await screen.findByRole("dialog", { name });
  await first?.();
  const button = within(dialog).getByRole("button", { name: save });
  await waitFor(() => expect(button).toBeEnabled());
  // As a return to the tab does it: without waiting for the answer.
  const readBehind = (key = from) =>
    act(async () => {
      void queryClient.refetchQueries({ queryKey: key, exact: true });
      await Promise.resolve();
    });
  return { user, bodies, dialog, button, readBehind };
}
type Opened = Awaited<ReturnType<typeof opened>>;

async function expectHeld({ user, bodies, dialog, button }: Opened) {
  expect(button).toBeDisabled();
  expect(within(dialog).getByText(/may have changed/)).toBeVisible();
  await user.click(button);
  expect(bodies).toEqual([]);
}
/** Read at last: the form is free, with the new figure, and says what it was. */
async function expectFree({ user, bodies, dialog, button }: Opened, { sends, before }: Case) {
  await waitFor(() => expect(button).toBeEnabled());
  if (before !== undefined) expect(within(dialog).getByText(wasOnce(before))).toBeVisible();
  await user.click(button);
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject(sends);
}
const tryAgain = ({ user, dialog }: Opened) =>
  user.click(within(dialog).getByRole("button", { name: "Try again" }));

describe.each(CASES)("$name", (form) => {
  test("nothing is saved from an old read, and after Try again it is the new one that is sent", async () => {
    const it = await opened(form);
    read = down;
    await it.readBehind();
    expect(await within(it.dialog).findByText(BEFORE_SAVING)).toBeVisible();
    await expectHeld(it);
    read = () => Promise.resolve(form.now);
    await tryAgain(it);
    await expectFree(it, form);
  });

  test("another read that fails does not hold it", async () => {
    const it = await opened(form);
    readOther = down;
    await it.readBehind(otherThan(form.from));
    expect(await screen.findByText(/^Couldn't refresh/)).toBeInTheDocument();
    expect(within(it.dialog).queryByText(/may have changed/)).toBeNull();
    expect(it.button).toBeEnabled();
    await it.user.click(it.button);
    await waitFor(() => expect(it.bodies).toHaveLength(1));
  });

  test("a read that hangs holds it, and goes on holding it when Try again hangs too", async () => {
    const it = await opened(form);
    read = never;
    await it.readBehind();
    expect(it.button).toBeEnabled();
    await seconds(15);
    // Nothing has failed yet, so nothing says that it has.
    expect(within(it.dialog).getByText(/^Checking the latest figure… What is shown/)).toBeVisible();
    await expectHeld(it);
    await tryAgain(it);
    await seconds(2);
    expect(within(it.dialog).getByRole("button", { name: "Still trying…" })).toBeVisible();
    await expectHeld(it);
    // Given up at last, and asked for anew: still not an answer.
    await seconds(20);
    expect(within(it.dialog).getByText(BEFORE_SAVING)).toBeVisible();
    await tryAgain(it);
    await seconds(2);
    await expectHeld(it);
    read = () => Promise.resolve(form.now);
    await seconds(31);
    await tryAgain(it);
    await expectFree(it, form);
  });

  test("the connection coming back does not free it until the read is made", async () => {
    const it = await opened(form);
    onlineManager.setOnline(false);
    // Offline alone holds nothing: only a read that was asked for and could not be made.
    expect(it.button).toBeEnabled();
    let answer = (_record: Rec): void => undefined;
    read = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await it.readBehind();
    expect(await within(it.dialog).findByText(/^No connection\./)).toBeVisible();
    await expectHeld(it);
    act(() => onlineManager.setOnline(true));
    await seconds(2);
    await expectHeld(it);
    await act(async () => {
      answer(form.now);
      await Promise.resolve();
    });
    await expectFree(it, form);
  });
});

test.each(EDITS)(
  "$name: saved while the record is old, it sends only what was typed, and says that the record is old",
  async (form) => {
    const it = await opened(form);
    read = down;
    await it.readBehind();
    expect(await within(it.dialog).findByText(/^May be out of date: read on/)).toBeVisible();
    expect(it.button).toBeEnabled();
    await it.user.click(it.button);
    await waitFor(() => expect(it.bodies).toEqual([form.sends]));
  },
);

test.each(EDITS)(
  "$name: a detail changed elsewhere is not sent back as it was, and says so",
  async (form) => {
    const it = await opened(form);
    read = () => Promise.resolve(form.now);
    await it.readBehind();
    expect((await within(it.dialog).findAllByText(/^Changed since you opened this/)).length).toBe(
      form.name === "Edit driver details" ? 2 : 1,
    );
    await it.user.click(it.button);
    await waitFor(() => expect(it.bodies).toEqual([form.sends]));
  },
);

test("a sheet closed and opened again finds the read still old", async () => {
  const user = userEvent.setup();
  function Reopened() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open it
        </button>
        <Behind from={["lease", "l1"]}>
          {(r) => (
            <RenewLeaseSheet
              open={open}
              onOpenChange={setOpen}
              leaseId="l1"
              currentRentMinor={money(r["rent"])}
            />
          )}
        </Behind>
      </>
    );
  }
  read = () => Promise.resolve({ rent: "8000000" });
  const { queryClient } = renderWithProviders(<Reopened />);
  await screen.findByRole("dialog");
  read = down;
  await act(() => queryClient.refetchQueries());
  read = never;
  await act(async () => {
    void queryClient.refetchQueries();
    await Promise.resolve();
  });
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Open it" }));
  expect(await screen.findByRole("button", { name: "Save new terms" })).toBeDisabled();
});

test("the same figure entered again, or a detail typed over and put back, is the person's own", async () => {
  const user = userEvent.setup();
  const [driver] = EDITS;
  if (driver === undefined) throw new Error("no case");
  read = () => Promise.resolve(driver.was);
  const { queryClient } = renderWithProviders(
    <Behind from={driver.from}>
      {(r) => (
        <>
          {driver.sheet(r)}
          <SetServiceIntervalSheet
            open
            onOpenChange={none}
            vehicleId="v1"
            currentServiceIntervalKm={r["mobile"] === "0771111111" ? 5000 : 7500}
          />
        </>
      )}
    </Behind>,
  );
  const mobile = await screen.findByLabelText(/Mobile/);
  const interval = screen.getByLabelText(/Kilometres between/);
  for (const [field, same] of [
    [mobile, "0771111111"],
    [interval, "5000"],
  ] as const) {
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.change(field, { target: { value: same } });
  }
  await user.tab();
  read = () => Promise.resolve(driver.now);
  await act(() => queryClient.refetchQueries());
  // What nobody touched has followed.
  await screen.findByText(wasOnce("Rs 1,000"));
  expect(mobile).toHaveValue("0771111111");
  expect(interval).toHaveValue(5000);
  expect(screen.queryByText(wasOnce("5000"))).toBeNull();
});

test("what has been typed stays when the record is read again", async () => {
  const user = userEvent.setup();
  const renew = CASES.find(({ name }) => name === "Renew") as Case;
  read = () => Promise.resolve(renew.was);
  const { queryClient } = renderWithProviders(<Behind from={renew.from}>{renew.sheet}</Behind>);
  await user.click(await screen.findByRole("button", { name: "Rs 80,000" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("button", { name: "Rs 800,000.05" })).toBeInTheDocument();
  read = () => Promise.resolve(renew.now);
  await act(() => queryClient.refetchQueries());
  expect(screen.getByRole("button", { name: "Rs 800,000.05" })).toBeInTheDocument();
});

/** What each shows from a read is only for the person to see. */
const SHOWN: Case[] = [
  {
    name: "Record a loan payment",
    from: ["vehicle", "v1", "loan"],
    sheet: (r) => (
      <RecordLoanPaymentSheet
        open
        onOpenChange={none}
        vehicleId="v1"
        loan={partOf(r)}
        today={today}
        onSettleInstead={none}
      />
    ),
    was: openLoan,
    now: openLoan,
    save: "Record the payment",
    first: () => enterMoney(userEvent.setup(), "Amount paid", "5"),
    sends: { amountMinor: "5" },
  },
  {
    name: "Record deposit movement",
    from: ["driver", "d1", "view"],
    sheet: (r) => (
      <DepositMovementSheet
        open
        onOpenChange={none}
        party={{ type: "driver", id: "d1" }}
        depositId="dep1"
        obligations={[partOf(r)]}
        obligationsFrom={["driver", "d1", "view"]}
        today={today}
      />
    ),
    was: DUE,
    now: DUE,
    save: "Record movement",
    first: async () => {
      fireEvent.change(screen.getByLabelText("Movement"), { target: { value: "applied" } });
      fireEvent.change(await screen.findByLabelText("Arrears"), { target: { value: DUE.id } });
      await enterMoney(userEvent.setup(), "Amount", "5");
    },
    sends: { amountMinor: "5", obligationId: DUE.id },
  },
];

test.each(SHOWN)(
  "$name: the figure it shows is said to be old, and what was typed is saved",
  async (form) => {
    const it = await opened(form);
    expect(within(it.dialog).queryByText(/May be out of date/)).toBeNull();
    read = down;
    await it.readBehind();
    expect(await within(it.dialog).findByText(/^May be out of date: read on/)).toBeVisible();
    expect(it.button).toBeEnabled();
    await it.user.click(it.button);
    await waitFor(() => expect(it.bodies).toHaveLength(1));
    expect(it.bodies[0]).toMatchObject(form.sends);
  },
);

test("Something else, and its pad: saved from an old read, which the pad says beside the expected amount", async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  read = () => Promise.resolve({ expected: "500000" });
  const { queryClient } = renderWithProviders(
    <Behind from={["day"]}>
      {(r) => (
        <SomethingElseSheet
          open
          onOpenChange={none}
          expectedMinor={money(r["expected"])}
          expectedFrom={[["day"]]}
          onSave={onSave}
        />
      )}
    </Behind>,
  );
  await screen.findByRole("dialog");
  read = down;
  await act(() => queryClient.refetchQueries());
  await user.click(screen.getByRole("button", { name: "Enter earned today" }));
  const pad = screen.getByRole("dialog", { name: "Earned today" });
  expect(within(pad).getByText("Rs 5,000").parentElement).toHaveTextContent(
    /expected Rs 5,000\s*May be out of date: read on/,
  );
  await user.click(within(pad).getByRole("button", { name: "5" }));
  await user.click(within(pad).getByRole("button", { name: "Save" }));
  await enterMoney(user, "Received today", "5");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onSave).toHaveBeenCalledWith(5n, 5n);
});

/** A screen whose every read can fail from one moment on. */
function server(answers: Rec) {
  const state = { answers, fails: (_path: string) => false };
  const get = vi.fn((path: string): Promise<unknown> => {
    if (state.fails(path)) return down();
    const known = Object.keys(state.answers).find((key) => path.startsWith(key));
    return Promise.resolve(known === undefined ? [] : state.answers[known]);
  });
  return { state, get: get as never };
}
const everything = () => true;
/** Another read on the same screen, which can fail by itself. */
function AndAnother({ children }: { children: React.ReactNode }) {
  useQuery({ queryKey: ["another"], queryFn: () => readOther() });
  return children;
}

test("Settings: Save waits, by the button and by the keyboard, and only what was typed is sent", async () => {
  const user = userEvent.setup();
  const settings = {
    autoWaiveThresholdMinor: "50000",
    depositHoldDays: 14,
    paperworkWarnDays: 30,
    holdExpiryDays: 7,
  };
  const { state, get } = server({ "/api/business-settings": settings });
  const patch = vi.fn((_path: string, body: Rec) => Promise.resolve({ ...settings, ...body }));
  const { queryClient } = renderWithProviders(
    <AndAnother>
      <BusinessSettingsScreen onBack={none} />
    </AndAnother>,
    { get, patch: patch as never },
    undefined,
    { userId: "u1", businessId: "b1", role: "owner_manager" },
  );
  const [held, warn] = await screen.findAllByRole("textbox");
  if (held === undefined || warn === undefined) throw new Error("no fields");
  await user.clear(held);
  await user.type(held, "21");
  readOther = down;
  await act(() => queryClient.refetchQueries({ queryKey: ["another"] }));
  expect(screen.getByRole("button", { name: "Save settings" })).toBeEnabled();
  state.fails = everything;
  await act(() => queryClient.refetchQueries({ queryKey: ["business-settings"] }));
  const save = screen.getByRole("button", { name: "Save settings" });
  await waitFor(() => expect(save).toBeDisabled());
  expect(screen.getByText(/recorded\. Try again before saving/)).toBeVisible();
  await user.type(held, "{Enter}");
  expect(patch).not.toHaveBeenCalled();

  state.fails = () => false;
  state.answers["/api/business-settings"] = { ...settings, paperworkWarnDays: 45 };
  await act(() => queryClient.refetchQueries({ queryKey: ["business-settings"] }));
  await waitFor(() => expect(warn).toHaveValue("45"));
  expect(screen.getByText(wasOnce("30"))).toBeVisible();
  await user.click(save);
  await waitFor(() => expect(patch).toHaveBeenCalledOnce());
  expect(patch.mock.calls[0]?.[1]).toEqual({ depositHoldDays: 21 });
});

test("Business allowance follows the list it came from", async () => {
  const user = userEvent.setup();
  const admin = {
    id: "a1",
    displayName: "Kamal",
    email: null,
    activeBusinessCount: 1,
    isPlatformAdmin: true,
  };
  const { state, get } = server({ "/api/admin/users": [{ ...admin, businessAllowance: 2 }] });
  const { queryClient } = renderWithProviders(
    <AndAnother>
      <UsersListScreen onBack={none} />
    </AndAnother>,
    { get },
  );
  await user.click(await screen.findByRole("button", { name: /Kamal/ }));
  await user.click(await screen.findByRole("button", { name: /Set business allowance/ }));
  expect(await screen.findByLabelText("Allowance")).toHaveValue("2");
  readOther = down;
  await act(() => queryClient.refetchQueries({ queryKey: ["another"] }));
  expect(screen.getByRole("button", { name: "Save allowance" })).toBeEnabled();
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save allowance" })).toBeDisabled(),
  );
  state.fails = () => false;
  state.answers["/api/admin/users"] = [{ ...admin, businessAllowance: 5 }];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(screen.getByLabelText("Allowance")).toHaveValue("5"));
  expect(screen.getByText(wasOnce("2"))).toBeVisible();
  expect(screen.getByRole("button", { name: "Save allowance" })).toBeEnabled();
});

test("Ownership shares wait for the partners they are filled in from, and for no other read; what was typed stays", async () => {
  const user = userEvent.setup();
  const partner = (userId: string, displayName: string) => ({
    id: `m-${userId}`,
    userId,
    displayName,
    role: "owner_manager",
  });
  const [kamal, nimal] = [partner("u1", "Kamal"), partner("u2", "Nimal")];
  const { state, get } = server({
    "/api/vehicle": [vehicle],
    "/api/business-member": [kamal, nimal],
  });
  const { queryClient } = renderWithProviders(
    <PartnerSetupScreen today={today} onBack={none} />,
    { get },
    undefined,
    { userId: "u1", businessId: "b1", role: "owner_manager" },
  );
  await user.click(await screen.findByRole("button", { name: "Setup" }));
  await user.click(await screen.findByRole("button", { name: "Set ownership shares" }));
  await user.selectOptions(await screen.findByLabelText("Vehicle"), "v1");
  const share = (name: string) => screen.getByLabelText(`${name} share`);
  expect(share("Kamal")).toHaveValue("100");
  await user.type(share("Nimal"), "40");
  await user.clear(share("Nimal"));
  const save = screen.getByRole("button", { name: "Save shares" });
  state.fails = (path) => !path.startsWith("/api/business-member");
  await act(() => queryClient.refetchQueries());
  expect(save).toBeEnabled();
  await user.type(share("Nimal"), "40");
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(BEFORE_SAVING)).toBeVisible();
  expect(save).toBeDisabled();

  // The other way about: the whole share is filled in for whoever is first.
  state.fails = () => false;
  state.answers["/api/business-member"] = [nimal, kamal];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(share("Kamal")).toHaveValue(""));
  expect(share("Nimal")).toHaveValue("40");
  expect(screen.getByText(wasOnce("100"))).toBeVisible();
});

test("Change role goes on from an old list of members, and says that it is old", async () => {
  const user = userEvent.setup();
  const member = { id: "m2", userId: "u2", displayName: "Nimal", role: "manager" };
  const { state, get } = server({ "/api/business-member": [member] });
  const { queryClient } = renderWithProviders(<MembersScreen onBack={none} />, { get }, undefined, {
    userId: "u1",
    businessId: "b1",
    role: "owner_manager",
  });
  await user.click(await screen.findByRole("button", { name: /Nimal/ }));
  await user.click(await screen.findByRole("button", { name: /Change role/ }));
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(/^May be out of date: read on/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Save role" })).toBeEnabled();
});

test("Cancel this rental says beside the deposit that it is old, and goes on", async () => {
  const user = userEvent.setup();
  const { state, get } = server({ "/api/lease/l1/deposit": { id: "dep1", heldMinor: "5000000" } });
  const { queryClient } = renderWithProviders(
    <CancelRentalSection lease={partOf({ id: "l1" })} customerName="Nimal" startsOn="1 Sept" />,
    { get },
  );
  await user.click(screen.getByRole("button", { name: "Cancel this rental" }));
  expect(await screen.findByText(/You still hold the deposit of Rs 50,000/)).toBeVisible();
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(/^May be out of date: read on/)).toBeVisible();
  expect(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel this rental" }),
  ).toBeEnabled();
});

const vehicle = {
  id: "v1",
  registration: "NB-1",
  vehicleType: "Car",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "A",
};

test("Book a trip: the last step waits, and sends the driver's trip fee as it is now", async () => {
  const user = userEvent.setup();
  const driver = { id: "d1", name: "Sunil", mobile: null, driverTripFeeMinor: "900000" };
  const { state, get } = server({
    "/api/vehicle/v1/": [],
    "/api/vehicle/v1": vehicle,
    "/api/driver": [driver],
  });
  const post = vi.fn((_path: string, _body: unknown) => Promise.resolve({ id: "t1" }));
  const { queryClient } = renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={none} onBooked={none} />,
    { get, post: post as never },
  );
  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: /Choose driver/ }));
  await user.click(await screen.findByRole("button", { name: "Sunil" }));
  // The driver's own read holds it, and nothing else on the screen does.
  state.fails = (path) => !path.startsWith("/api/driver");
  await act(() => queryClient.refetchQueries());
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("button", { name: "Book trip" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Back" }));
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  // Nothing is saved by going on.
  await user.click(screen.getByRole("button", { name: "Next" }));
  const book = screen.getByRole("button", { name: "Book trip" });
  await waitFor(() => expect(book).toBeDisabled());
  expect(screen.getByRole("button", { name: "Hold instead" })).toBeDisabled();
  expect(screen.getByText(/recorded\. Try again before saving/)).toBeVisible();
  state.fails = () => false;
  state.answers["/api/driver"] = [{ ...driver, driverTripFeeMinor: "1000000" }];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(book).toBeEnabled());
  expect(screen.getByText("Rs 10,000")).toBeVisible();
  expect(screen.getByText(wasOnce("Rs 9,000"))).toBeVisible();
  await user.click(book);
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(post.mock.calls[0]?.[1]).toMatchObject({ driverFeeMinor: "1000000" });
});

test("Start a rental: a package's limit and fee are not sent from an old list; with none chosen it goes on", async () => {
  const user = userEvent.setup();
  const pack = {
    id: "p1",
    name: "City",
    dailyLimitKm: 100,
    excessRateMinorPerKm: "5000",
    archivedAt: null,
  };
  const { state, get } = server({
    "/api/vehicle/v1": vehicle,
    "/api/mileage-package": [pack],
    "/api/customer": [{ id: "c1", name: "Nimal", mobile: null }],
  });
  const { queryClient } = renderWithProviders(
    <StartLeaseScreen vehicleId="v1" today={today} onBack={none} onCreated={none} />,
    { get },
  );
  const next = async (times: number) => {
    for (let i = 0; i < times; i += 1)
      await user.click(screen.getByRole("button", { name: "Next" }));
  };
  await user.click(await screen.findByRole("button", { name: /Choose customer/ }));
  await user.click(await screen.findByRole("button", { name: "Nimal" }));
  await next(1);
  await user.click(screen.getByRole("button", { name: /Enter monthly amount/ }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await next(5);
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  expect(screen.getByRole("button", { name: "Start rental" })).toBeEnabled();

  for (let i = 0; i < 3; i += 1) await user.click(screen.getByRole("button", { name: "Back" }));
  await user.click(screen.getByRole("button", { name: /City/ }));
  fireEvent.change(screen.getByLabelText(/Odometer|Starting/i), { target: { value: "1000" } });
  await user.click(screen.getByRole("button", { name: "In person" }));
  await next(3);
  const startRental = screen.getByRole("button", { name: "Start rental" });
  expect(startRental).toBeDisabled();
  // The packages are read; the rest still fails.
  state.fails = (path) => !path.startsWith("/api/mileage-package");
  state.answers["/api/mileage-package"] = [{ ...pack, dailyLimitKm: 80 }];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(startRental).toBeEnabled());
  expect(screen.getByText("City: 80 km a day, Rs 50 for each km over")).toBeVisible();
  expect(screen.getByText(wasOnce("100 km a day, Rs 50 for each km over"))).toBeVisible();
});

test("Book a trip with no fee recorded for the driver, or one typed over it, waits for no read", async () => {
  const user = userEvent.setup();
  const { state, get } = server({
    "/api/vehicle/v1/": [],
    "/api/vehicle/v1": vehicle,
    "/api/driver": [
      { id: "d1", name: "Sunil", mobile: null, driverTripFeeMinor: null },
      { id: "d2", name: "Ajith", mobile: null, driverTripFeeMinor: "900000" },
    ],
  });
  const { queryClient } = renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={none} onBooked={none} />,
    { get },
  );
  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: /Choose driver/ }));
  await user.click(await screen.findByRole("button", { name: "Sunil" }));
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("button", { name: "Book trip" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Back" }));
  await user.click(screen.getByRole("button", { name: /Sunil/ }));
  await user.click(await screen.findByRole("button", { name: "Ajith" }));
  await user.click(screen.getByRole("button", { name: "Rs 9,000" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("button", { name: "Book trip" })).toBeEnabled();
});

test("a sheet opened on a row of a list shows that row as the list has it now", async () => {
  const user = userEvent.setup();
  const deposit = {
    depositId: "dep1",
    partyType: "customer",
    partyId: "c1",
    partyName: "Nimal",
    holdReleaseDate: "2026-08-01",
    heldMinor: "5000000",
  };
  const { state, get } = server({ "/api/home/deposit-releases": [deposit] });
  const { queryClient } = renderWithProviders(
    <DepositReleasesScreen onBack={none} onSelectParty={none} />,
    { get },
  );
  await user.click(await screen.findByRole("button", { name: "Release" }));
  const release = await screen.findByRole("dialog");
  expect(release).toHaveTextContent("50,000");
  // Only shown: a refund names no amount, so it is said to be old and goes on.
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  expect(await within(release).findByText(/^May be out of date: read on/)).toBeVisible();
  expect(within(release).getByRole("button", { name: "Refund the deposit" })).toBeEnabled();
  state.fails = () => false;
  state.answers["/api/home/deposit-releases"] = [{ ...deposit, heldMinor: "2000000" }];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(release).toHaveTextContent("20,000"));
});

test("a correction shows the payment as it is now, and waits for the payment but not for its history", async () => {
  const user = userEvent.setup();

  const payment = {
    id: "pay1",
    direction: "received",
    partyType: "customer",
    amountMinor: "700000",
    occurredOn: "2026-08-01",
    status: "posted",
  };
  const month = server({
    "/api/audit-log": { entries: [] },
    "/api/payment": [payment],
    "/api/accounting-period": new Promise(() => undefined),
  });
  const closing = renderWithProviders(
    <CloseMonthScreen today={today} onBack={none} />,
    { get: month.get },
    undefined,
    { userId: "u1", businessId: "b1", role: "owner_manager" },
  );
  await user.click(await screen.findByRole("button", { name: /7,000/ }));
  const correct = await screen.findByRole("dialog");
  expect(correct).toHaveTextContent("7,000");
  month.state.answers["/api/payment"] = [{ ...payment, amountMinor: "900000" }];
  await act(() => closing.queryClient.refetchQueries({ queryKey: ["payment"] }));
  await waitFor(() => expect(correct).toHaveTextContent("9,000"));

  const save = within(correct).getByRole("button", { name: "Correct payment" });
  fireEvent.input(within(correct).getByLabelText(/Reason/), { target: { value: "short" } });
  await user.click(within(correct).getByRole("button", { name: "We absorb it" }));
  await enterMoney(user, "Difference", "5");
  await waitFor(() => expect(save).toBeEnabled());
  month.state.fails = (path) => path.startsWith("/api/audit-log");
  await act(() => closing.queryClient.refetchQueries({ queryKey: ["audit-log"] }));
  expect(closing.queryClient.getQueryState(["audit-log", "payment", "pay1"])?.status).toBe("error");
  expect(within(correct).queryByText(BEFORE_SAVING)).toBeNull();
  expect(save).toBeEnabled();
  month.state.fails = everything;
  await act(() => closing.queryClient.refetchQueries({ queryKey: ["payment"] }));
  await waitFor(() => expect(save).toBeDisabled());
});

test("the confirm to close a month, already open when the checklist goes old, waits for it and for nothing else", async () => {
  const user = userEvent.setup();
  const { state, get } = server({
    "/api/payment": [],
    "/api/accounting-period/checklist": {
      period: { id: "p1", periodStart: "2026-07-01", periodEnd: "2026-07-31" },
      checklist: {},
    },
  });
  const post = vi.fn(down);
  const { queryClient } = renderWithProviders(
    <CloseMonthScreen today={today} onBack={none} />,
    { get, post },
    undefined,
    { userId: "u1", businessId: "b1", role: "owner_manager" },
  );
  const open = screen.getByRole("button", { name: /Close this month/ });
  await waitFor(() => expect(open).toBeEnabled());
  await user.click(open);
  const confirm = await screen.findByRole("button", { name: "Close July permanently" });
  state.fails = (path) => path === "/api/payment";
  await act(() => queryClient.refetchQueries());
  expect(confirm).toBeEnabled();
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(confirm).toBeDisabled());
  await user.click(confirm);
  expect(post).not.toHaveBeenCalled();
});

test("a confirm in a form that is held waits as well", async () => {
  const user = userEvent.setup();
  const confirmed = vi.fn();
  read = () => Promise.resolve({});
  const { queryClient } = renderWithProviders(
    <Behind from={["lease", "l1"]}>
      {() => (
        <Sheet open onOpenChange={none} title="Renew" heldBy={[["lease", "l1"]]}>
          <Dialog
            open
            onOpenChange={none}
            title="Sure?"
            footer={
              <DialogConfirmFooter confirmLabel="Yes" onConfirm={confirmed} onCancel={none} />
            }
          />
        </Sheet>
      )}
    </Behind>,
  );
  const yes = await screen.findByRole("button", { name: "Yes" });
  expect(yes).toBeEnabled();
  read = down;
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(yes).toBeDisabled());
  await user.click(yes);
  expect(confirmed).not.toHaveBeenCalled();
});

const VIEW = {
  owedToUsMinor: "0",
  owedByUsMinor: "0",
  days: [],
  trips: [],
  advances: [],
  offsets: [],
  deposit: null,
  owedToUsObligations: [],
};

test("the driver statement: no Print from old figures, and the browser's own print says that they are old", async () => {
  const { state, get } = server({
    "/api/driver/d1/balances": { driverId: "d1", owedToUsMinor: "800000", owedByUsMinor: "0" },
    "/api/driver/d1/view": VIEW,
    "/api/driver/d1": { id: "d1", name: "Sunil", mobile: null },
  });
  const { queryClient, container } = renderWithProviders(
    <AppShell shell="operate">
      <DriverStatementScreen driverId="d1" today={today} onBack={none} />
    </AppShell>,
    { get },
  );
  expect(await screen.findByRole("button", { name: "Print" })).toBeEnabled();
  const paper = () => container.querySelector(".print-area")?.textContent ?? "";
  expect(paper()).not.toMatch(/may have changed/);
  state.fails = (path) => path.endsWith("/balances");
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(screen.queryByRole("button", { name: "Print" })).toBeNull());
  expect(paper()).toMatch(
    /^Couldn't refresh\. What is shown was read on .* and may have changed\./,
  );
  expect(paper()).toContain("8,000");
  state.fails = () => false;
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByRole("button", { name: "Print" })).toBeInTheDocument();
});

test("a month closed elsewhere, whose own figures will not come: the ones shown instead say when they were read", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-08-10T04:00:00Z") });
  const month = {
    id: "p1",
    periodStart: "2026-08-01",
    periodEnd: "2026-08-31",
    status: "open",
    closedAt: null,
  };
  const figures = partOf<VehicleMonthResponse>({
    period: month,
    vehicles: [
      {
        vehicleId: "v1",
        registration: "NB-1234",
        earnedMinor: "18000000",
        costsMinor: "0",
        profitMinor: "18000000",
        noEntriesYet: false,
        ownerShares: [],
      },
    ],
    vehiclesWithoutArrangement: [],
  });
  const { state, get } = server({
    "/api/accounting-period": [month],
    "/api/reports/vehicle-month": figures,
  });
  const { queryClient } = renderWithProviders(
    <AppShell shell="review">
      <VehicleMonthReportScreen periodId="p1" onPeriodChange={none} onBack={none} />
    </AppShell>,
    { get },
  );
  await screen.findAllByText(/180,000/);
  vi.setSystemTime(new Date("2026-08-10T09:00:00Z"));
  state.answers["/api/accounting-period"] = [
    { ...month, status: "closed", closedAt: "2026-08-10" },
  ];
  state.fails = (path) => path.includes("vehicle-month");
  await act(() => queryClient.refetchQueries({ queryKey: ["accounting-period"] }));
  expect(await screen.findByText(/read on 10 Aug 2026, 09:30 and may have changed/)).toBeVisible();
  expect(screen.getAllByText(/180,000/).length).toBeGreaterThan(0);

  // Asking again asks for the closed month's own, and then there is nothing to say.
  state.fails = () => false;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByText(/may have changed/)).toBeNull(), {
    timeout: 3_000,
  });
});

const DAILY_LEASE = {
  id: "dl1",
  effectiveFrom: "2026-06-01",
  effectiveTo: null,
  dailyLeaseAmountMinor: "500000",
  amounts: [{ dailyLeaseAmountMinor: "500000", effectiveFrom: "2026-06-01", effectiveTo: null }],
  driverId: "d1",
  driverName: "Sunil Perera",
};
const skipped = { id: "x1", exceptionDate: "2026-08-21", reason: "Festival" };
const overviewWithDailyLease = () => {
  const it = server({
    "/api/vehicle/v1/daily-lease": [DAILY_LEASE],
    "/api/daily-lease/dl1/exception": [skipped],
    "/api/vehicle/v1/": [],
    "/api/vehicle/v1": {
      id: "v1",
      registration: "NB-1234",
      vehicleType: "Bus",
      lifecycle: "active",
      serviceIntervalKm: null,
      arrangement: "B",
    },
  });
  const view = renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={none}
      onViewCalendar={none}
      onStartDailyLease={none}
      onBookTrip={none}
      onSelectLease={none}
      onSelectIncident={none}
    />,
    { get: it.get },
  );
  return { ...it, ...view };
};

test("the skipped days stay when they could not be read again, with no error of their own", async () => {
  const { state, queryClient } = overviewWithDailyLease();
  expect(await screen.findByText("Festival")).toBeVisible();
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  // What comes of the failure is drawn a moment after it.
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getByText("Festival")).toBeVisible();
  expect(screen.queryByText(/Couldn't (load|reach)/)).toBeNull();
});

test.each([
  ["Change daily lease driver", "Change driver"],
  ["Change the daily lease amount", "Change the daily lease amount"],
  ["Skip daily lease day", "Skip daily lease day"],
  ["End daily lease", "End daily lease"],
])("%s names its daily lease from an old list, says so, and is not held", async (action, title) => {
  const user = userEvent.setup();
  const { state, queryClient } = overviewWithDailyLease();
  await screen.findByText("Festival");
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  await user.click(screen.getByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: action }));
  const sheet = await screen.findByRole("dialog", { name: title });
  expect(await within(sheet).findByText("Sunil Perera")).toBeVisible();
  expect(within(sheet).getByText(/^May be out of date: read on/)).toBeVisible();
  expect(within(sheet).queryByText(/before saving/)).toBeNull();
});

test("what a trip pauses is the amounts in force on its days, and says when they are old", async () => {
  const user = userEvent.setup();
  const day = {
    businessDate: today,
    arrangement: "B",
    sourceId: "dl1",
    dayRecordState: null,
  };
  const raised = {
    ...DAILY_LEASE,
    dailyLeaseAmountMinor: "700000",
    amounts: [
      { dailyLeaseAmountMinor: "500000", effectiveFrom: "2026-06-01", effectiveTo: "2026-06-30" },
      { dailyLeaseAmountMinor: "700000", effectiveFrom: "2026-07-01", effectiveTo: null },
    ],
  };
  const { state, get } = server({
    "/api/vehicle/v1/calendar": [day],
    "/api/vehicle/v1/daily-lease": [raised],
    "/api/vehicle/v1/": [],
    "/api/vehicle/v1": partOf({ id: "v1", registration: "NB-1234", lifecycle: "active" }),
  });
  const { queryClient } = renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={none} onBooked={none} />,
    { get },
  );
  const next = async () => user.click(await screen.findByRole("button", { name: "Next" }));
  await next();
  await next();
  expect(await screen.findByText(/This pauses 1 day/)).toHaveTextContent("Rs 7,000");
  state.fails = (path) => path.includes("daily-lease");
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(/^May be out of date: read on/)).toBeVisible();
  expect(screen.getByText(/This pauses 1 day/)).toHaveTextContent(
    /Rs 7,000\s*\) disappears\s*\.\s*May be out of date: read on/,
  );
});
