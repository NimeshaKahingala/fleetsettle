import { asBusinessDate, parse } from "@fleetsettle/shared";
import type { VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AppShell } from "../design/primitives/AppShell.js";
import { useQueryState } from "../lib/useQueryState.js";
import { enterMoney } from "../test/loanFixtures.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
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
import { CloseMonthScreen } from "./period/CloseMonthScreen.js";
import { VehicleMonthReportScreen } from "./reports/VehicleMonthReportScreen.js";
import { BusinessSettingsScreen } from "./settings/BusinessSettingsScreen.js";
import { BookTripScreen } from "./trips/BookTripScreen.js";
import { EditVehicleSheet } from "./vehicles/EditVehicleSheet.js";
import { RenewVehicleDocumentSheet } from "./vehicles/RenewVehicleDocumentSheet.js";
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

function Behind({ children }: { children: (record: Rec) => React.ReactNode }) {
  const state = useQueryState(useQuery({ queryKey: ["record"], queryFn: () => read() }));
  return state.kind === "ready" ? children(state.data) : null;
}

/** Only the fields the sheet under test reads. */
const partOf = <T,>(fields: object) => fields as T;
const money = (value: unknown) => parse(value as string);

interface Case {
  name: string;
  sheet: (record: Rec) => React.ReactNode;
  was: Rec;
  now: Rec;
  save: string;
  /** Something the save needs besides. */
  first?: () => void;
  sends: Rec;
}

const CASES: Case[] = [
  {
    name: "Mark received",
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
  },
  {
    name: "Settle insurance claim",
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
  },
  {
    name: "Renew",
    sheet: (r) => (
      <RenewLeaseSheet open onOpenChange={none} leaseId="l1" currentRentMinor={money(r["rent"])} />
    ),
    was: { rent: "8000000" },
    now: { rent: "9000000" },
    save: "Save new terms",
    sends: { rentAmountMinor: "9000000" },
  },
  {
    name: "Write off",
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
  },
  {
    name: "Service interval",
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
  },
  {
    name: "Renew paperwork",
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
  },
];

/** The one detail typed is sent; the other, changed elsewhere meanwhile, is not sent back as it was. */
const EDITS: Case[] = [
  {
    name: "Edit driver details",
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
    sheet: (r) => <EditVehicleSheet open onOpenChange={none} vehicle={r as never} />,
    was: { id: "v1", registration: "NB-1", vehicleType: "Bus" },
    now: { id: "v1", registration: "NB-1", vehicleType: "Car" },
    save: "Save vehicle details",
    first: () =>
      fireEvent.input(screen.getByLabelText("Registration"), { target: { value: "NB-2" } }),
    sends: { registration: "NB-2" },
  },
];

afterEach(() => {
  vi.useRealTimers();
});

test.each([...CASES, ...EDITS])(
  "$name: nothing is saved from an old read, and after Try again it is the new one that is filled in",
  async ({ name, sheet, was, now, save, first, sends }) => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    const write = vi.fn((_path: string, body: unknown) => {
      bodies.push(body);
      return down();
    });
    read = () => Promise.resolve(was);
    const { queryClient } = renderWithProviders(
      <AppShell shell="operate">
        <Behind>{sheet}</Behind>
      </AppShell>,
      { post: write, patch: write, put: write },
    );
    const dialog = await screen.findByRole("dialog", { name });
    first?.();
    const button = within(dialog).getByRole("button", { name: save });
    expect(button).toBeEnabled();

    read = down;
    await act(() => queryClient.refetchQueries());
    expect(await within(dialog).findByText(BEFORE_SAVING)).toBeVisible();
    expect(button).toBeDisabled();
    const form = dialog.querySelector("form");
    if (form !== null) await user.click(button);
    expect(write).not.toHaveBeenCalled();

    read = () => Promise.resolve(now);
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await waitFor(() => expect(bodies).toHaveLength(1));
    if (EDITS.some((edit) => edit.name === name)) expect(bodies[0]).toEqual(sends);
    else expect(bodies[0]).toMatchObject(sends);
  },
);

test("what has been typed stays when the record is read again", async () => {
  const user = userEvent.setup();
  const renew = CASES.find(({ name }) => name === "Renew") as Case;
  read = () => Promise.resolve(renew.was);
  const { queryClient } = renderWithProviders(<Behind>{renew.sheet}</Behind>);
  await user.click(await screen.findByRole("button", { name: "Rs 80,000" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("button", { name: "Rs 800,000.05" })).toBeInTheDocument();
  read = () => Promise.resolve(renew.now);
  await act(() => queryClient.refetchQueries());
  expect(screen.getByRole("button", { name: "Rs 800,000.05" })).toBeInTheDocument();
});

test("Something else, and its pad: neither goes on from an old expected amount, and both say so", async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  read = () => Promise.resolve({ expected: "500000" });
  const { queryClient } = renderWithProviders(
    <Behind>
      {(r) => (
        <SomethingElseSheet
          open
          onOpenChange={none}
          expectedMinor={money(r["expected"])}
          onSave={onSave}
        />
      )}
    </Behind>,
  );
  await user.click(await screen.findByRole("button", { name: "Enter earned today" }));
  const pad = screen.getByRole("dialog", { name: "Earned today" });
  expect(within(pad).getByText("Rs 5,000")).toBeInTheDocument();
  await user.click(within(pad).getByRole("button", { name: "5" }));
  read = down;
  await act(() => queryClient.refetchQueries());
  expect(await within(pad).findByText(BEFORE_SAVING)).toBeVisible();
  expect(within(pad).getByRole("button", { name: "Save" })).toBeDisabled();
  read = () => Promise.resolve({ expected: "600000" });
  await user.click(within(pad).getByRole("button", { name: "Try again" }));
  expect(await within(pad).findByText("Rs 6,000")).toBeInTheDocument();
  // The digit typed before is still there.
  await user.click(within(pad).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: "Rs 0.05" })).toBeInTheDocument();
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
    <BusinessSettingsScreen onBack={none} />,
    { get, patch: patch as never },
    undefined,
    { userId: "u1", businessId: "b1", role: "owner_manager" },
  );
  const [held, warn] = await screen.findAllByRole("textbox");
  if (held === undefined || warn === undefined) throw new Error("no fields");
  await user.clear(held);
  await user.type(held, "21");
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
  const { queryClient } = renderWithProviders(<UsersListScreen onBack={none} />, { get });
  await user.click(await screen.findByRole("button", { name: /Kamal/ }));
  await user.click(await screen.findByRole("button", { name: /Set business allowance/ }));
  expect(await screen.findByLabelText("Allowance")).toHaveValue("2");
  state.fails = everything;
  await act(() => queryClient.refetchQueries());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save allowance" })).toBeDisabled(),
  );
  state.fails = () => false;
  state.answers["/api/admin/users"] = [{ ...admin, businessAllowance: 5 }];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(screen.getByLabelText("Allowance")).toHaveValue("5"));
  expect(screen.getByRole("button", { name: "Save allowance" })).toBeEnabled();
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
  expect(screen.getByRole("button", { name: "Start rental" })).toBeDisabled();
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
  expect(await within(correct).findByText(/may have changed/)).toBeVisible();
  expect(save).toBeEnabled();
  month.state.fails = everything;
  await act(() => closing.queryClient.refetchQueries({ queryKey: ["payment"] }));
  await waitFor(() => expect(save).toBeDisabled());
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

beforeEach(() => {
  window.history.pushState(null, "", "/");
});
