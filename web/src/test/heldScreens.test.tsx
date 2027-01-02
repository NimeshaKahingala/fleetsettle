import { asBusinessDate } from "@fleetsettle/shared";
import { onlineManager } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MileagePackagesScreen } from "../features/cash/MileagePackagesScreen.js";
import { PartnerDetailScreen } from "../features/cash/PartnerDetailScreen.js";
import { PartnerSetupScreen } from "../features/cash/PartnerSetupScreen.js";
import { ReceiptSheet } from "../features/costs/ReceiptSheet.js";
import { IncidentScreen } from "../features/incidents/IncidentScreen.js";
import { CancelRentalSection } from "../features/leases/CancelRentalSection.js";
import { CloseLeaseScreen } from "../features/leases/CloseLeaseScreen.js";
import { OpeningBalanceScreen } from "../features/opening-balance/OpeningBalanceScreen.js";
import { CustomerDetailScreen } from "../features/people/CustomerDetailScreen.js";
import { DriverDetailScreen } from "../features/people/DriverDetailScreen.js";
import { BookTripScreen } from "../features/trips/BookTripScreen.js";
import { TripDetailScreen } from "../features/trips/TripDetailScreen.js";
import { StartDailyLeaseScreen } from "../features/vehicles/StartDailyLeaseScreen.js";
import { StartLeaseScreen } from "../features/vehicles/StartLeaseScreen.js";
import { VehicleOverviewScreen } from "../features/vehicles/VehicleOverviewScreen.js";
import { ApiError, NoAnswerError } from "../lib/api.js";
import { keepClosingSheets, tapAgain } from "./closingSheet.js";
import { chooseAction } from "./entityActions.js";
import { expectSavedRetrySettles } from "./lapsedSession.js";
import { enterMoney } from "./loanFixtures.js";
import { renderWithProviders } from "./renderWithProviders.js";
import {
  expectChangedRetryRefused,
  expectKeyEach,
  expectNoDoubtLeft,
  unansweredPost,
  withRequestKey,
} from "./requestKey.js";

/** GAP-280 (M-61): `heldEntries` for the saves that only a whole screen can reach. */

const day = "2026-08-15";
const today = asBusinessDate(day);
const noop = () => {};
const owner = { userId: "u1", businessId: "b1", role: "owner_manager" as const };

type User = ReturnType<typeof userEvent.setup>;
type Sent = [path: string, body: unknown];

const press = async (user: User, name: string | RegExp) =>
  user.click(await screen.findByRole("button", { name }));
const type = async (user: User, label: string | RegExp, text: string) => {
  const field = await screen.findByLabelText(label);
  await user.clear(field);
  await user.type(field, text);
};
const why = (n: number) => `why ${n.toString()}`;

function renderScreen(
  ui: ReactElement,
  reads: Record<string, unknown> = {},
  answer?: unknown,
  send = vi.fn((_path: string, _body: unknown) =>
    Promise.resolve((answer ?? { id: "saved" }) as never),
  ),
) {
  const get = vi.fn((path: string) =>
    Promise.resolve(
      (path.includes("/view?") ? history : path in reads ? reads[path] : []) as never,
    ),
  );
  const rendered = renderWithProviders(
    ui,
    { get, post: send, put: send, patch: send },
    undefined,
    owner,
  );
  return { send, ...rendered };
}

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

const customer = { id: "c1", customerType: "person", name: "Nimal Perera", mobile: null };
const vehicles = ["v1", "v2"].map((id) => ({
  id,
  registration: `CAB-${id}`,
  vehicleType: "Car",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "A",
}));
const drivers = ["d1", "d2"].map((id) => ({
  id,
  name: `Driver ${id}`,
  mobile: null,
  driverDayFeeMinor: null,
  driverTripFeeMinor: null,
  licenceExpiry: null,
}));
const lease = {
  id: "l1",
  vehicleId: "v1",
  customerId: "c1",
  status: "active",
  startDate: "2026-01-12",
  endDate: null,
  billingDay: 12,
  rentAmountMinor: "7000000",
  mileageDailyLimitKm: null,
  mileageExcessRateMinor: null,
  reminderDaysBefore: 3,
};

/* ---------- Sheets a screen opens itself ---------- */

interface SheetCase {
  name: string;
  /** Its request carries one (GAP-279), beside what `sent` lists. */
  repeatKey?: true;
  ui: ReactElement;
  reads?: Record<string, unknown>;
  /** Opens the sheet and enters the first or the second entry. */
  enter: (user: User, n: number) => Promise<void>;
  save: string;
  sent: (n: number) => Sent;
}

const partner = <PartnerDetailScreen userId="u1" today={today} onBack={noop} />;
const partnerRow = (id: string) => ({
  id,
  userId: "u1",
  fromUserId: "u1",
  vehicleId: null,
  amountMinor: "5",
  amountRecordedMinor: "5",
  amountCountedMinor: "5",
  discrepancyMinor: "0",
  discrepancyBearer: null,
  destination: "BOC",
  reference: null,
  kind: "payout",
  occurredOn: day,
  contributedOn: day,
  bankedOn: day,
  note: null,
  voidedAt: null,
  voidedReason: null,
  replacesId: null,
});
const partnerReads = {
  "/api/partner/u1": {
    userId: "u1",
    displayName: "Nimal",
    period: { id: "p1", periodStart: "2026-08-01", periodEnd: "2026-08-31" },
    putIn: { contributionsMinor: "0", outOfPocketMinor: "0" },
    takenOut: { payoutsMinor: "0", settlementsMinor: "0" },
    earned: { profitShareMinor: "0", managementFeeMinor: "0" },
    holdingMinor: "0",
    balanceMinor: "0",
  },
  "/api/capital-contribution?userId=u1": [partnerRow("c1"), partnerRow("c2")],
  "/api/partner-payout?userId=u1": [partnerRow("po1"), partnerRow("po2")],
  "/api/banking-event?userId=u1": [partnerRow("b1"), partnerRow("b2")],
};
/** The row's own button and the sheet's have the same words: the rows come first. */
const voidRow = (button: string) => async (user: User, n: number) => {
  const rows = await screen.findAllByRole("button", { name: button });
  await user.click(rows[n - 1] as HTMLElement);
  await screen.findByRole("dialog");
  await type(user, "Reason", why(n));
};
const setup = <PartnerSetupScreen today={today} onBack={noop} />;
const setupReads = {
  "/api/vehicle": vehicles,
  "/api/business-member": [
    { id: "bm1", userId: "u1", displayName: "Nimal", role: "owner_manager" },
    { id: "bm3", userId: "u3", displayName: "Ravi", role: "manager" },
  ],
};

const sheets: SheetCase[] = [
  {
    name: "partner contribution",
    repeatKey: true,
    ui: partner,
    reads: partnerReads,
    enter: async (user, n) => {
      await chooseAction(user, "Partner money", "Capital contribution");
      await enterMoney(user, "Amount", n.toString());
    },
    save: "Save contribution",
    sent: (n) => [
      "/api/capital-contribution",
      { userId: "u1", amountMinor: n.toString(), contributedOn: day },
    ],
  },
  {
    name: "partner payout",
    repeatKey: true,
    ui: partner,
    reads: partnerReads,
    enter: async (user, n) => {
      await chooseAction(user, "Partner money", "Partner payout");
      if (n === 2) await press(user, "Settlement");
      await enterMoney(user, "Amount", n.toString());
    },
    save: "Save payout",
    sent: (n) => [
      "/api/partner-payout",
      {
        userId: "u1",
        amountMinor: n.toString(),
        kind: n === 1 ? "payout" : "partner_settlement",
        occurredOn: day,
      },
    ],
  },
  {
    name: "void contribution",
    ui: partner,
    reads: partnerReads,
    enter: voidRow("Void contribution"),
    save: "Void contribution",
    sent: (n) => [`/api/capital-contribution/c${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void payout",
    ui: partner,
    reads: partnerReads,
    enter: voidRow("Void payout"),
    save: "Void payout",
    sent: (n) => [`/api/partner-payout/po${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void banking",
    ui: partner,
    reads: partnerReads,
    enter: voidRow("Void banking"),
    save: "Void banking",
    sent: (n) => [`/api/banking-event/b${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "ownership shares",
    ui: setup,
    reads: setupReads,
    enter: async (user, n) => {
      await chooseAction(user, "Setup", "Set ownership shares");
      await user.selectOptions(await screen.findByLabelText("Vehicle"), `v${n.toString()}`);
      await type(user, "Nimal share", "100");
    },
    save: "Save shares",
    sent: (n) => [
      "/api/ownership-share",
      {
        vehicleId: `v${n.toString()}`,
        effectiveFrom: day,
        shares: [{ userId: "u1", shareBp: 10000 }],
      },
    ],
  },
  {
    name: "vehicle sharing",
    ui: setup,
    reads: setupReads,
    enter: async (user, n) => {
      await chooseAction(user, "Setup", "Share vehicle");
      await user.selectOptions(await screen.findByLabelText("Vehicle"), `v${n.toString()}`);
      await user.selectOptions(screen.getByLabelText("Manager"), "u3");
    },
    save: "Save sharing",
    sent: (n) => [
      "/api/management-fee-agreement",
      expect.objectContaining({ vehicleId: `v${n.toString()}`, managerUserId: "u3" }),
    ],
  },
  {
    name: "mileage package",
    ui: <MileagePackagesScreen onBack={noop} />,
    enter: async (user, n) => {
      await press(user, "Add package");
      await type(user, "Name", why(n));
      await type(user, "Daily limit", n.toString());
      await enterMoney(user, "Excess fee per km", n.toString());
    },
    save: "Save package",
    sent: (n) => [
      "/api/mileage-package",
      { name: why(n), dailyLimitKm: n, excessRateMinorPerKm: n.toString() },
    ],
  },
];

describe.each(sheets)("GAP-280: $name", ({ ui, reads, enter, save, repeatKey, ...it }) => {
  const sent = (n: number): Sent => {
    const [path, body] = it.sent(n);
    return [path, repeatKey === true ? withRequestKey(body) : body];
  };
  const saveIt = async (user: User) => {
    const button = (await screen.findAllByRole("button", { name: save })).at(-1) as HTMLElement;
    expect(button).toBeEnabled();
    await user.click(button);
    return button;
  };
  const close = async (user: User) => {
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  test("saved offline, it is sent as it was, not as the next one stands", async () => {
    const user = userEvent.setup();
    const { send } = renderScreen(ui, reads);
    await enter(user, 1);
    onlineManager.setOnline(false);
    await saveIt(user);
    await close(user);
    await enter(user, 2);

    onlineManager.setOnline(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls).toEqual([sent(1)]);
    expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  });

  test("a second one saved while it waits is sent after it", async () => {
    const user = userEvent.setup();
    const { send } = renderScreen(ui, reads);
    await enter(user, 1);
    onlineManager.setOnline(false);
    await saveIt(user);
    await close(user);
    await enter(user, 2);
    expect(screen.getByText(/^Your last entry is waiting for a connection/)).toBeInTheDocument();
    await saveIt(user);
    expect(send).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls).toEqual([sent(1), sent(2)]);
    if (repeatKey === true) expectKeyEach(send.mock.calls);
  });

  test("a second tap while the sheet slides away sends nothing more", async () => {
    const keepThem = keepClosingSheets();
    const user = userEvent.setup();
    const { send } = renderScreen(ui, reads);
    await enter(user, 1);
    keepThem();
    const button = await saveIt(user);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await tapAgain(button);
    expect(send.mock.calls).toEqual([sent(1)]);
  });

  test("refused by a lapsed sign-in, then saved by a second tap, it is not told as unrecorded", async () => {
    const user = userEvent.setup();
    const { send, queryClient } = renderScreen(ui, reads);
    await enter(user, 1);
    await expectSavedRetrySettles(queryClient, send, async () => void (await saveIt(user)));
  });
});

describe.each(sheets.filter(({ repeatKey }) => repeatKey === true))(
  "GAP-279: $name",
  ({ ui, reads, enter, save }) => {
    test("tried again after no answer and saved, leaves no doubt behind", async () => {
      const user = userEvent.setup();
      const unanswered = unansweredPost();
      renderScreen(ui, reads, undefined, unanswered.post);
      await enter(user, 1);
      await expectNoDoubtLeft(user, save, unanswered, () => enter(user, 2));
    });

    test("changed after no answer, it is refused as already saved, in words", async () => {
      const user = userEvent.setup();
      const unanswered = unansweredPost();
      renderScreen(ui, reads, undefined, unanswered.post);
      await enter(user, 1);
      await expectChangedRetryRefused(user, save, unanswered, async () => {
        await press(user, "Rs 0.01");
        await press(user, "9");
        await press(user, "Save");
      });
    });
  },
);

/** GAP-364 (f): these share a hook with the two above and have no repeat key. */
test.each(sheets.filter(({ name }) => ["void contribution", "void payout"].includes(name)))(
  "GAP-280: $name, tried again after no answer and saved, is still in doubt",
  async ({ ui, reads, enter, save }) => {
    const user = userEvent.setup();
    const { send } = renderScreen(ui, reads);
    send.mockRejectedValueOnce(new NoAnswerError(undefined));
    await enter(user, 1);
    await press(user, save);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: save })).toBeEnabled());
    await press(user, save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(send).toHaveBeenCalledTimes(2);

    await enter(user, 2);
    expect(await screen.findByText(/^About an earlier entry: /)).toBeInTheDocument();
  },
);

/* ---------- Screens that are themselves the form ---------- */

interface FormCase {
  name: string;
  ui: (onDone: () => void) => ReactElement;
  reads?: Record<string, unknown>;
  answer?: unknown;
  /** Fills the form in up to its save button. */
  enter: (user: User) => Promise<void>;
  save: string;
  /** Alters the form while the save waits. */
  change: (user: User) => Promise<void>;
  sent: Sent;
}

const next = async (user: User, times: number) => {
  for (let i = 0; i < times; i++) await press(user, "Next");
};
const closeReads = {
  "/api/lease/l1": lease,
  "/api/customer/c1": customer,
  "/api/lease/l1/closure-summary": {
    unpaidObligations: [],
    totalUnpaidMinor: "0",
    openIncidents: [],
  },
  "/api/lease/l1/deposit": { id: "dep", status: "held", heldMinor: "5", holdReleaseDate: null },
};
const closeLease = (onDone: () => void) => (
  <CloseLeaseScreen leaseId="l1" today={today} onBack={noop} onClosed={onDone} />
);
const finalPeriod = {
  billingPeriodId: "bp1",
  obligationId: "o1",
  periodEnd: day,
  daysCount: 4,
  allowanceKm: null,
  amountMinor: "9",
};

const forms: FormCase[] = [
  {
    name: "start a rental",
    ui: (onDone) => (
      <StartLeaseScreen vehicleId="v1" today={today} onBack={noop} onCreated={onDone} />
    ),
    reads: { "/api/vehicle/v1": vehicles[0], "/api/customer": [customer] },
    enter: async (user) => {
      await press(user, /^Choose customer/);
      await user.click(await screen.findByText("Nimal Perera"));
      await next(user, 1);
      await enterMoney(user, "Monthly amount", "5");
      await next(user, 5);
    },
    save: "Start rental",
    change: async (user) => {
      for (let i = 0; i < 5; i++) await press(user, "Back");
      await press(user, "Rs 0.05");
      await press(user, "9");
      await press(user, "Save");
    },
    sent: ["/api/lease", expect.objectContaining({ customerId: "c1", rentAmountMinor: "5" })],
  },
  {
    name: "start a daily lease",
    ui: (onDone) => (
      <StartDailyLeaseScreen vehicleId="v1" today={today} onBack={noop} onCreated={onDone} />
    ),
    reads: { "/api/vehicle/v1": { ...vehicles[0], arrangement: "B" }, "/api/driver": drivers },
    enter: async (user) => {
      await press(user, "Choose driver");
      await user.click(await screen.findByText("Driver d1"));
      await enterMoney(user, "Daily lease amount", "5");
    },
    save: "Start daily lease",
    change: async (user) => {
      await press(user, "Rs 0.05");
      await press(user, "9");
      await press(user, "Save");
    },
    sent: [
      "/api/daily-lease",
      {
        vehicleId: "v1",
        driverId: "d1",
        patternType: "every_day",
        effectiveFrom: day,
        dailyLeaseAmountMinor: "5",
      },
    ],
  },
  {
    name: "book a trip",
    ui: (onDone) => <BookTripScreen vehicleId="v1" today={today} onBack={noop} onBooked={onDone} />,
    reads: { "/api/vehicle/v1": vehicles[0] },
    enter: async (user) => {
      await type(user, /^Destination/, "Kandy");
      await next(user, 2);
    },
    save: "Book trip",
    change: async (user) => {
      await press(user, "Back");
      await press(user, "Back");
      await type(user, /^Destination/, "Galle");
    },
    sent: [
      "/api/trip",
      { vehicleId: "v1", startDate: day, endDate: day, destination: "Kandy", asHold: false },
    ],
  },
  {
    name: "stop the clock on a rental",
    ui: closeLease,
    reads: closeReads,
    answer: { finalPeriod },
    enter: async () => {
      await screen.findByRole("button", { name: "Stop the clock" });
    },
    save: "Stop the clock",
    change: (user) => type(user, /^Note/, "later"),
    sent: ["/api/lease/l1/close", { closingDate: day, finalPeriodMode: "days_used" }],
  },
  {
    name: "stop the clock with a closing reading",
    ui: closeLease,
    reads: {
      ...closeReads,
      "/api/lease/l1": { ...lease, mileageDailyLimitKm: 100, mileageExcessRateMinor: "5000" },
    },
    answer: { finalPeriod },
    enter: async (user) => {
      await user.click(await screen.findByLabelText("Read the closing odometer now"));
      await type(user, "Closing odometer (km)", "4400");
      await press(user, "At return");
    },
    save: "Stop the clock",
    change: async (user) => {
      await type(user, "Closing odometer (km)", "9999");
      await press(user, "Photo");
      await press(user, "Charge the full period");
    },
    sent: [
      "/api/lease/l1/close",
      {
        closingDate: day,
        finalPeriodMode: "days_used",
        closingOdometerKm: 4400,
        odometerSource: "at_return",
      },
    ],
  },
  {
    name: "settle a rental's deposit",
    ui: closeLease,
    reads: { ...closeReads, "/api/lease/l1": { ...lease, status: "closing" } },
    answer: { depositId: "dep", status: "refunded", heldMinor: "0", holdReleaseDate: null },
    enter: async (user) => {
      await next(user, 2);
      await press(user, "Refund");
    },
    save: "Settle deposit",
    change: (user) => press(user, "Retain"),
    sent: ["/api/lease/l1/settle-deposit", { action: "refund", occurredOn: day }],
  },
];

describe.each(forms)("GAP-280: $name", ({ ui, reads, answer, enter, save, change, sent }) => {
  test("saved offline, it is sent as it was, whatever the form says by then", async () => {
    const user = userEvent.setup();
    const { send } = renderScreen(ui(noop), reads, answer);
    await enter(user);
    onlineManager.setOnline(false);
    await press(user, save);
    await change(user);

    onlineManager.setOnline(true);
    await waitFor(() => expect(send.mock.calls).toEqual([sent]));
  });

  test("answered after the screen was left, it takes nobody anywhere, and the screen says so", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const { send, rerender } = renderScreen(ui(onDone), reads, answer);
    await enter(user);
    onlineManager.setOnline(false);
    await press(user, save);
    rerender(<p>elsewhere</p>);
    rerender(ui(onDone));
    if (save === "Settle deposit") await next(user, 2);
    expect(
      await screen.findByText(/^Your last entry is waiting for a connection/),
    ).toBeInTheDocument();

    onlineManager.setOnline(true);
    await waitFor(() => expect(send.mock.calls).toEqual([sent]));
    expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  test("refused by a lapsed sign-in, then saved by a second tap, it is not told as unrecorded", async () => {
    const user = userEvent.setup();
    const { send, queryClient } = renderScreen(ui(noop), reads, answer);
    await enter(user);
    await expectSavedRetrySettles(queryClient, send, () => press(user, save));
  });
});

/* ---------- One press, nothing typed: what it acts on is fixed at the press ---------- */

const incident = (id: string) => ({
  id,
  vehicleId: "v1",
  leaseId: null,
  status: "open",
  occurredOn: day,
  description: "Bumper",
  offRoadFrom: null,
  offRoadTo: null,
  rentTreatment: null,
  closedAt: null,
  bottomLine: {
    totalRepairCostMinor: "0",
    totalRecoveredMinor: "0",
    pendingRecoveryMinor: "0",
    netCostMinor: "0",
  },
  recoveries: [],
  insuranceClaim: null,
});
const hold = (id: string) => ({
  id,
  vehicleId: "v1",
  customerId: null,
  driverId: null,
  status: "hold",
  startDate: day,
  endDate: day,
  destination: null,
  agreedAmountMinor: "0",
  driverFeeMinor: "0",
  closingDate: null,
  cancelReason: null,
  advanceDisposition: null,
  holdExpiresOn: day,
  receivable: null,
});
const driverScreen = (n: number) => (
  <DriverDetailScreen driverId={`d${n.toString()}`} onBack={noop} />
);
const history = {
  owedToUsMinor: "0",
  owedByUsMinor: "0",
  days: [],
  trips: [],
  advances: [],
  offsets: [],
  deposit: null,
  owedToUsObligations: [],
};
const driverReads: Record<string, unknown> = Object.fromEntries(
  drivers.flatMap((driver): [string, unknown][] => [
    [`/api/driver/${driver.id}`, driver],
    [
      `/api/driver/${driver.id}/balances`,
      { driverId: driver.id, owedToUsMinor: "0", owedByUsMinor: "0" },
    ],
  ]),
);
const vehicleScreen = (n: number) => (
  <VehicleOverviewScreen
    vehicleId={`v${n.toString()}`}
    onBack={noop}
    onViewCalendar={noop}
    onSelectLease={noop}
    onSelectIncident={noop}
    onStartDailyLease={() => undefined}
    onBookTrip={() => undefined}
  />
);

test.each<{
  name: string;
  ui: (n: number) => ReactElement;
  reads: Record<string, unknown>;
  act: (user: User) => Promise<void>;
  sent: Sent;
}>([
  {
    name: "close an incident",
    ui: (n) => <IncidentScreen incidentId={`i${n.toString()}`} today={today} onBack={noop} />,
    reads: { "/api/incident/i1": incident("i1"), "/api/incident/i2": incident("i2") },
    act: (user) => press(user, "Close incident"),
    sent: ["/api/incident/i1/close", {}],
  },
  {
    name: "confirm a hold",
    ui: (n) => <TripDetailScreen tripId={`t${n.toString()}`} today={today} onBack={noop} />,
    reads: { "/api/trip/t1": hold("t1"), "/api/trip/t2": hold("t2") },
    act: (user) => press(user, "Confirm"),
    sent: ["/api/trip/t1/confirm", {}],
  },
  {
    name: "archive a vehicle",
    ui: vehicleScreen,
    reads: { "/api/vehicle/v1": vehicles[0], "/api/vehicle/v2": vehicles[1] },
    act: async (user) => {
      await chooseAction(user, "Vehicle actions", "Archive vehicle");
      await press(user, "Archive vehicle");
    },
    sent: ["/api/vehicle/v1/archive", {}],
  },
  {
    name: "link a driver's account",
    ui: driverScreen,
    reads: driverReads,
    act: (user) => chooseAction(user, "Driver actions", "Create account link"),
    sent: ["/api/driver/d1/link-invite", {}],
  },
  {
    name: "unlink a driver's account",
    ui: driverScreen,
    reads: driverReads,
    act: async (user) => {
      await chooseAction(user, "Driver actions", "Unlink account");
      await press(user, "Unlink account");
    },
    sent: ["/api/driver/d1/unlink", {}],
  },
])("GAP-280: $name, held offline, is about the one it was pressed on", async (it) => {
  const user = userEvent.setup();
  const { send, rerender } = renderScreen(it.ui(1), it.reads);
  await screen.findAllByRole("button");
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  onlineManager.setOnline(false);
  await it.act(user);
  rerender(it.ui(2));

  onlineManager.setOnline(true);
  await waitFor(() => expect(send.mock.calls).toEqual([it.sent]));
});

test.each([
  {
    name: "a driver",
    ui: driverScreen(1),
    reads: driverReads,
    menu: "Driver actions",
    action: "Archive driver",
    path: "/api/driver/d1/archive",
  },
  {
    name: "a customer",
    ui: <CustomerDetailScreen customerId="c1" onBack={noop} />,
    reads: { "/api/customer/c1": customer },
    menu: "Customer actions",
    action: "Archive customer",
    path: "/api/customer/c1/archive",
  },
])(
  "GAP-280: archiving $name offline keeps the reason it was given",
  async ({ ui, reads, menu, action, path }) => {
    const user = userEvent.setup();
    const { send } = renderScreen(ui, reads);
    await chooseAction(user, menu, action);
    await type(user, "Reason", "first");
    onlineManager.setOnline(false);
    await press(user, action);
    await type(user, "Reason", "changed since");

    onlineManager.setOnline(true);
    await waitFor(() => expect(send.mock.calls).toEqual([[path, { reason: "first" }]]));
  },
);

/* ---------- The odd ones ---------- */

test("GAP-280: a receipt removed offline is the one that was chosen, and so is the next", async () => {
  const user = userEvent.setup();
  const receipts = ["a1", "a2"].map((id) => ({
    id,
    kind: "expense_receipt",
    subjectType: "expense",
    subjectId: "e1",
    contentType: "image/jpeg",
    sizeBytes: 5,
    uploadedAt: "2026-08-08T10:00:00Z",
  }));
  const post = vi.fn((_path: string, _body: unknown) => Promise.resolve(null as never));
  renderWithProviders(
    <ReceiptSheet open onOpenChange={noop} subjectType="expense" subjectId="e1" />,
    {
      get: vi.fn(() => Promise.resolve(receipts as never)),
      post,
      getBlob: vi.fn(() =>
        Promise.resolve({
          blob: new Blob(["fake!"], { type: "image/jpeg" }),
          contentType: "image/jpeg",
        }),
      ),
    },
  );
  const remove = async (n: number) => {
    await press(user, `Receipt ${n.toString()} of 2`);
    await press(user, "Remove receipt");
    await type(user, "Reason", why(n));
    await press(user, "Remove receipt");
  };
  await screen.findByRole("button", { name: "Receipt 2 of 2" });
  onlineManager.setOnline(false);
  await remove(1);
  await user.keyboard("{Escape}");
  await remove(2);
  expect(post).not.toHaveBeenCalled();

  onlineManager.setOnline(true);
  await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  expect(post.mock.calls).toEqual([
    ["/api/attachment/a1/void", { reason: "why 1" }],
    ["/api/attachment/a2/void", { reason: "why 2" }],
  ]);
});

test("GAP-280: a rental cancelled offline says it is waiting, and is cancelled once", async () => {
  const user = userEvent.setup();
  const { send } = renderScreen(
    <CancelRentalSection
      lease={lease as never}
      customerName="Nimal Perera"
      startsOn="20 Aug 2026"
    />,
    { "/api/lease/l1/deposit": null },
  );
  await press(user, "Cancel this rental");
  onlineManager.setOnline(false);
  await waitFor(() => expect(confirmCancel()).toBeEnabled());
  await user.click(confirmCancel());
  await user.keyboard("{Escape}");
  await press(user, "Cancel this rental");
  expect(
    await screen.findByText(/^Your last entry is waiting for a connection/),
  ).toBeInTheDocument();

  onlineManager.setOnline(true);
  expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  expect(send.mock.calls).toEqual([["/api/lease/l1/cancel", {}]]);
});

const openingBatch = (entries: unknown[]) => ({
  id: "b",
  goLiveDate: day,
  status: "draft",
  committedAt: null,
  entries,
});

test("GAP-280: opening balances saved offline are the list as it stood, and the next list waits for them", async () => {
  const user = userEvent.setup();
  const ui = <OpeningBalanceScreen today={today} onBack={noop} />;
  const saved = openingBatch([
    { id: "x", kind: "customer_due", amountMinor: "5", partyCustomerId: "c1", vehicleId: null },
  ]);
  const reads: Record<string, unknown> = {
    "/api/opening-balance": openingBatch([]),
    "/api/customer": [customer],
    "/api/driver": drivers,
    "/api/vehicle": vehicles,
  };
  const { send, rerender } = renderScreen(ui, reads, saved);
  await press(user, "Add a starting figure");
  await user.click(await screen.findByText("A customer owes us"));
  await press(user, "Choose customer");
  await user.click(await screen.findByText("Nimal Perera"));
  await enterMoney(user, "Amount", "5");
  await press(user, "Add to the list");
  onlineManager.setOnline(false);
  await press(user, "Save as draft");
  await press(user, "Remove Nimal Perera");

  // Left and opened again: the list the server had before is not offered for saving.
  rerender(<p>elsewhere</p>);
  rerender(ui);
  expect(
    await screen.findByText(/^Your last entry is waiting for a connection/),
  ).toBeInTheDocument();
  for (const name of ["Add a starting figure", "Save as draft", "Confirm and go live"]) {
    expect(screen.getByRole("button", { name })).toBeDisabled();
  }
  // Something was entered, and its date chosen: it is in the save that waits.
  expect(screen.queryByText("Nothing entered yet.")).toBeNull();
  expect(screen.queryByText("Go-live date")).toBeNull();

  reads["/api/opening-balance"] = saved;
  onlineManager.setOnline(true);
  expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  expect(send.mock.calls).toEqual([
    [
      "/api/opening-balance",
      {
        goLiveDate: day,
        entries: [{ kind: "customer_due", amountMinor: "5", partyCustomerId: "c1" }],
      },
    ],
  ]);
  expect(screen.getByRole("button", { name: "Save as draft" })).toBeEnabled();
  expect(await screen.findByText("Rs 0.05")).toBeInTheDocument();
  expect(screen.getByText("Go-live date")).toBeInTheDocument();
});

/** A draft of two dues, read from the server. */
function renderOpeningDraft() {
  const ui = <OpeningBalanceScreen today={today} onBack={noop} />;
  const due = { kind: "customer_due", partyCustomerId: "c1", vehicleId: null };
  const draft = openingBatch([
    { ...due, id: "x", amountMinor: "5" },
    { ...due, id: "y", amountMinor: "7" },
  ]);
  const { send, rerender } = renderScreen(
    ui,
    {
      "/api/opening-balance": draft,
      "/api/customer": [customer],
      "/api/driver": drivers,
      "/api/vehicle": vehicles,
    },
    draft,
  );
  return {
    send,
    leave: () => rerender(<p>elsewhere</p>),
    comeBack: () => rerender(ui),
    removeOne: async (user: User) => {
      const [first] = await screen.findAllByRole("button", { name: "Remove Nimal Perera" });
      await user.click(first as HTMLElement);
    },
  };
}

test.each([
  {
    name: "refused",
    error: new ApiError(409, "PERIOD_CLOSED", "The first month is closed", "req-1"),
    says: "An earlier entry was not saved: The first month is closed",
  },
  {
    name: "not answered",
    error: new NoAnswerError(undefined),
    says: `About an earlier entry: ${new NoAnswerError(undefined).message}`,
  },
])(
  "GAP-280: opening balances $name after leaving say so, though an earlier draft was saved",
  async ({ error, says }) => {
    const user = userEvent.setup();
    const { send, leave, comeBack, removeOne } = renderOpeningDraft();
    const saveDraft = () => screen.getByRole("button", { name: "Save as draft" });
    await removeOne(user);
    await user.click(saveDraft());
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(saveDraft()).toBeEnabled());

    onlineManager.setOnline(false);
    await removeOne(user);
    await user.click(saveDraft());
    leave();
    send.mockRejectedValueOnce(error);
    onlineManager.setOnline(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    comeBack();
    expect(await screen.findByText(says)).toBeInTheDocument();
  },
);

test.each([
  { button: "Save as draft", open: async () => {} },
  {
    button: "Confirm and go live",
    open: async (user: User) => press(user, "Confirm and go live"),
  },
])(
  "GAP-280: opening balances not answered, then saved by the same button ($button), leave no doubt",
  async ({ button, open }) => {
    const user = userEvent.setup();
    const { send, leave, comeBack, removeOne } = renderOpeningDraft();
    const tap = async () =>
      user.click(screen.getAllByRole("button", { name: button }).at(-1) as HTMLElement);
    await removeOne(user);
    await open(user);
    if (button !== "Save as draft") await screen.findByRole("dialog");
    send.mockRejectedValueOnce(new NoAnswerError(undefined));
    await tap();
    expect(await screen.findByText(new NoAnswerError(undefined).message)).toBeInTheDocument();
    await tap();
    await waitFor(() =>
      expect(screen.queryByText(new NoAnswerError(undefined).message)).toBeNull(),
    );

    leave();
    comeBack();
    expect(await screen.findByText("Go-live date")).toBeInTheDocument();
    expect(screen.queryByText(/earlier entry/)).toBeNull();
  },
);

/** The sheet's own button: the screen behind it has one with the same words. */
function confirmCancel(): HTMLElement {
  return screen.getAllByRole("button", { name: "Cancel this rental" }).at(-1) as HTMLElement;
}
