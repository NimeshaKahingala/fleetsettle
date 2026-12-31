import { asBusinessDate } from "@fleetsettle/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { AppShell } from "../design/primitives/AppShell.js";
import { ApiError, MAY_HAVE_BEEN_SAVED, NoAnswerError } from "../lib/api.js";
import { watchEntryFields } from "../lib/entryOnScreen.js";
import { dailyLeaseRow } from "../test/dailyLeases.js";
import { enterMoney, openLoan } from "../test/loanFixtures.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
import { UsersListScreen } from "./admin/UsersListScreen.js";
import { PartnerSetupScreen } from "./cash/PartnerSetupScreen.js";
import { IncidentScreen } from "./incidents/IncidentScreen.js";
import { LeaseHubScreen } from "./leases/LeaseHubScreen.js";
import { CloseMonthScreen } from "./period/CloseMonthScreen.js";
import { BusinessSettingsScreen } from "./settings/BusinessSettingsScreen.js";
import { BookTripScreen } from "./trips/BookTripScreen.js";
import { TripDetailScreen } from "./trips/TripDetailScreen.js";
import { StartLeaseScreen } from "./vehicles/StartLeaseScreen.js";
import { VehicleOverviewScreen } from "./vehicles/VehicleOverviewScreen.js";

/**
 * M-28 (GAP-321): each form that waits for a read names it by its key, and that
 * key has to be the one the screen that opens it reads by. So every form here
 * is opened from its real screen, by every way there is to open it, with only
 * the answers of the server put in place.
 */
const today = asBusinessDate("2026-08-10");
const none = () => undefined;
const owner = { userId: "u1", businessId: "b1", role: "owner_manager" as const };
const down = () => Promise.reject<never>(new TypeError("Failed to fetch"));

type Answers = Record<string, unknown>;

function server(answers: Answers) {
  const state = { answers, fails: (_path: string): boolean => false };
  const get = vi.fn((path: string): Promise<unknown> => {
    if (state.fails(path)) return down();
    return Promise.resolve(state.answers[path] ?? []);
  });
  return { state, get: get as never, answer: get };
}

const vehicle = {
  id: "v1",
  registration: "NB-1",
  vehicleType: "Car",
  lifecycle: "active",
  serviceIntervalKm: 5000,
  arrangement: "A",
};
const VEHICLE = { "/api/vehicle/v1": vehicle };
const overview = (
  <VehicleOverviewScreen
    vehicleId="v1"
    onBack={none}
    onViewCalendar={none}
    onSelectLease={none}
    onSelectIncident={none}
    onStartDailyLease={none}
    onBookTrip={none}
  />
);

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
const customer = { id: "c1", customerType: "person", name: "Acme", mobile: null };
const due = {
  id: "o1",
  kind: "rent",
  dueOn: "2026-01-12",
  effectiveDueOn: "2026-01-12",
  amountMinor: "7000000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
};
const RENTAL = {
  "/api/lease/l1": lease,
  "/api/customer/c1": customer,
  "/api/lease/l1/obligation": [due],
};
const hub = <LeaseHubScreen leaseId="l1" onBack={none} onCloseLease={none} />;

const incident = (received: string) => ({
  id: "i1",
  vehicleId: "v1",
  leaseId: null,
  tripId: null,
  status: "recovery_pending",
  occurredOn: "2026-07-08",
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
  recoveries: [
    {
      id: "r1",
      incidentId: "i1",
      source: "customer",
      agreedAmountMinor: "5000000",
      receivedAmountMinor: received,
      replacesId: null,
      belongsToPeriodStart: null,
      voidedAt: null,
      voidedReason: null,
    },
  ],
  insuranceClaim: {
    id: "k1",
    incidentId: "i1",
    insurer: "Ceylinco",
    claimNumber: "77",
    claimedAmountMinor: "9000000",
    excessBorneMinor: "0",
    receivedAmountMinor: received,
    status: "submitted",
    submittedOn: "2026-07-09",
    settledOn: null,
  },
});
const incidentScreen = <IncidentScreen incidentId="i1" today={today} onBack={none} />;

const cost = (amountMinor: string) => ({
  id: "e1",
  vehicleId: "v1",
  tripId: null,
  incidentId: null,
  category: "tolls",
  amountMinor,
  spentOn: "2026-08-01",
  borneBy: "us",
  borneByDriverId: null,
  borneByCustomerId: null,
  paidByUserId: null,
  litres: null,
  note: null,
  voidedAt: null,
  voidedReason: null,
  odometerReadingId: null,
  odometerReadingKm: null,
  odometerReadingSource: null,
  replacesId: null,
});
const trip = {
  id: "t1",
  vehicleId: "v1",
  customerId: "c1",
  driverId: null,
  status: "in_progress",
  startDate: "2026-08-01",
  endDate: "2026-08-12",
  destination: "Kandy",
  agreedAmountMinor: "6000000",
  driverFeeMinor: null,
  closingDate: null,
  cancelReason: null,
  advanceDisposition: null,
  holdExpiresOn: null,
  receivable: null,
};

const user1 = (businessAllowance: number) => ({
  id: "a1",
  displayName: "Kamal",
  email: null,
  activeBusinessCount: 1,
  isPlatformAdmin: true,
  businessAllowance,
});
const settings = {
  autoWaiveThresholdMinor: "50000",
  depositHoldDays: 14,
  paperworkWarnDays: 30,
  holdExpiryDays: 7,
};
const partner = (userId: string, displayName: string) => ({
  id: `m-${userId}`,
  userId,
  displayName,
  role: "owner_manager",
});
const paid = (amountMinor: string) => ({
  id: "pay1",
  direction: "received",
  partyType: "customer",
  amountMinor,
  occurredOn: "2026-08-01",
  status: "posted",
});
const month = (periodStart: string, periodEnd: string) => ({
  period: { id: periodStart, periodStart, periodEnd },
  checklist: {},
});
const pack = (dailyLimitKm: number) => ({
  id: "p1",
  name: "City",
  dailyLimitKm,
  excessRateMinorPerKm: "5000",
  archivedAt: null,
});
const driver = (driverTripFeeMinor: string) => ({
  id: "d1",
  name: "Sunil",
  mobile: null,
  driverTripFeeMinor,
});

interface Held {
  form: string;
  screen: React.ReactElement;
  answers: Answers;
  /** The one read it waits for, and what that has when it is made again. */
  read: string;
  now: unknown;
  open: (user: UserEvent) => Promise<unknown>;
  save: string | RegExp;
  /** What it says of the new figure. */
  shows: () => unknown;
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
/** The first tap finds the screen; each after it, what the last one opened. */
const tap =
  (...names: (string | RegExp)[]) =>
  async (user: UserEvent) => {
    for (const name of names) {
      const all = await screen.findAllByRole("button", { name });
      await user.click(all[all.length - 1] as HTMLElement);
    }
  };
const changedFrom = (was: string) => screen.getByText(`Changed since you opened this: was ${was}.`);
const field = (label: string | RegExp, value: string) =>
  expect(screen.getByLabelText(label)).toHaveValue(value);
const reason = () =>
  fireEvent.input(screen.getByLabelText(/^Reason/), { target: { value: "Agreed" } });

const editExpense = (
  where: string,
  on: React.ReactElement,
  answers: Answers,
  read: string,
): Held => ({
  form: `Edit expense, ${where}`,
  screen: on,
  answers: { ...answers, [read]: [cost("700000")] },
  read,
  // A cost is never changed in place: a correction voids it (below).
  now: [cost("700000")],
  open: async (user) => {
    await tap(/Rs 7,000/, "Edit")(user);
    reason();
  },
  save: "Save changes",
  shows: () => within(screen.getByRole("dialog")).getByRole("button", { name: "Rs 7,000" }),
});

const FORMS: Held[] = [
  {
    form: "Mark received",
    screen: incidentScreen,
    answers: { "/api/incident/i1": incident("2000000") },
    read: "/api/incident/i1",
    now: incident("3500000"),
    open: tap("Mark received"),
    save: "Save",
    shows: () => changedFrom("Rs 20,000"),
  },
  {
    form: "Settle insurance claim",
    screen: incidentScreen,
    answers: { "/api/incident/i1": incident("2000000") },
    read: "/api/incident/i1",
    now: incident("3500000"),
    open: tap(/Ceylinco|Insurance claim/),
    save: "Save",
    shows: () => changedFrom("Rs 20,000"),
  },
  {
    form: "Renew",
    screen: hub,
    answers: RENTAL,
    read: "/api/lease/l1",
    now: { ...lease, rentAmountMinor: "8000000" },
    open: tap("Lease actions", "Renew"),
    save: "Save new terms",
    shows: () => changedFrom("Rs 70,000"),
  },
  {
    form: "Write off a due",
    screen: hub,
    answers: RENTAL,
    read: "/api/lease/l1/obligation",
    now: [{ ...due, status: "part_paid", settledMinor: "3000000" }],
    open: async (user) => {
      await tap(/Rs 70,000/, "Write off")(user);
      reason();
    },
    save: "Write off",
    shows: () => changedFrom("Rs 70,000"),
  },
  {
    form: "Service interval",
    screen: overview,
    answers: VEHICLE,
    read: "/api/vehicle/v1",
    now: { ...vehicle, serviceIntervalKm: 7500 },
    open: tap("Vehicle actions", "Service interval"),
    save: "Save service interval",
    shows: () => changedFrom("5000"),
  },
  {
    form: "Change arrangement",
    screen: overview,
    answers: VEHICLE,
    read: "/api/vehicle/v1",
    now: { ...vehicle, arrangement: "B" },
    open: tap("Vehicle actions", "Change arrangement"),
    save: "Change arrangement",
    shows: () => screen.getByText(/^Changed since you opened this/),
  },
  {
    form: "Renew paperwork, from the paper",
    screen: overview,
    answers: {
      ...VEHICLE,
      "/api/vehicle/v1/document": [
        { docType: "insurance", expiryDate: "2026-09-01", reference: "A" },
      ],
    },
    read: "/api/vehicle/v1/document",
    now: [{ docType: "insurance", expiryDate: "2027-09-01", reference: "B" }],
    open: tap(/^Insurance/),
    save: "Save paperwork",
    shows: () => [field(/^Reference/, "B"), changedFrom("1 Sept 2026")],
  },
  {
    form: "Settle and close a loan",
    screen: overview,
    answers: { ...VEHICLE, "/api/vehicle/v1/loan": [openLoan] },
    read: "/api/vehicle/v1/loan",
    now: [{ ...openLoan, remainingToPayMinor: "98000000" }],
    open: async (user) => {
      await tap("Settle and close")(user);
      await enterMoney(user, "Figure the lender quoted", "5");
    },
    save: "Settle and close",
    shows: () => within(screen.getByRole("dialog")).getByText("Rs 980,000"),
  },
  editExpense("from the vehicle", overview, VEHICLE, "/api/vehicle/v1/expense"),
  editExpense(
    "from the trip",
    <TripDetailScreen tripId="t1" today={today} onBack={none} />,
    { "/api/trip/t1": trip, "/api/customer/c1": customer },
    "/api/trip/t1/expense",
  ),
  editExpense(
    "from the incident",
    incidentScreen,
    { "/api/incident/i1": incident("0") },
    "/api/incident/i1/expense",
  ),
  {
    form: "Business allowance",
    screen: <UsersListScreen onBack={none} />,
    answers: { "/api/admin/users": [user1(2)] },
    read: "/api/admin/users",
    now: [user1(5)],
    open: tap(/Kamal/, /Set business allowance/),
    save: "Save allowance",
    shows: () => [field("Allowance", "5"), changedFrom("2")],
  },
  {
    form: "Business settings",
    screen: <BusinessSettingsScreen onBack={none} />,
    answers: { "/api/business-settings": settings },
    read: "/api/business-settings",
    now: { ...settings, paperworkWarnDays: 45 },
    open: () => screen.findAllByRole("textbox"),
    save: "Save settings",
    shows: () => changedFrom("30"),
  },
  {
    form: "Ownership shares",
    screen: <PartnerSetupScreen today={today} onBack={none} />,
    answers: {
      "/api/vehicle": [vehicle],
      "/api/business-member": [partner("u1", "Kamal"), partner("u2", "Nimal")],
    },
    read: "/api/business-member",
    now: [partner("u2", "Nimal"), partner("u1", "Kamal")],
    open: async (user) => {
      await tap("Setup", "Set ownership shares")(user);
      await user.selectOptions(await screen.findByLabelText("Vehicle"), "v1");
    },
    save: "Save shares",
    shows: () => field("Nimal share", "100"),
  },
  {
    form: "Correct a payment",
    screen: <CloseMonthScreen today={today} onBack={none} />,
    answers: {
      "/api/payment": [paid("700000")],
      "/api/accounting-period/checklist": month("2026-07-01", "2026-07-31"),
      "/api/audit-log/payment/pay1": { entries: [] },
    },
    read: "/api/payment",
    now: [paid("900000")],
    open: async (user) => {
      await tap(/7,000/)(user);
      reason();
      await tap("We absorb it")(user);
      await enterMoney(user, "Difference", "5");
    },
    save: "Correct payment",
    shows: () => expect(screen.getByRole("dialog")).toHaveTextContent("9,000"),
  },
  {
    form: "Close the month, its confirm already open",
    screen: <CloseMonthScreen today={today} onBack={none} />,
    answers: { "/api/accounting-period/checklist": month("2026-07-01", "2026-07-31") },
    read: "/api/accounting-period/checklist",
    now: month("2026-08-01", "2026-08-31"),
    open: async (user) => {
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Close this month" })).toBeEnabled(),
      );
      await tap("Close this month")(user);
    },
    save: /permanently$/,
    shows: () => screen.getByRole("button", { name: "Close August permanently" }),
  },
  {
    form: "Start a rental with a package",
    screen: <StartLeaseScreen vehicleId="v1" today={today} onBack={none} onCreated={none} />,
    answers: {
      ...VEHICLE,
      "/api/mileage-package": [pack(100)],
      "/api/customer": [{ id: "c1", name: "Nimal", mobile: null }],
    },
    read: "/api/mileage-package",
    now: [pack(80)],
    open: async (user) => {
      await tap(/Choose customer/, "Nimal", "Next")(user);
      await tap(/Enter monthly amount/, "5", "Save", "Next")(user);
      await tap("Next", /City/)(user);
      fireEvent.change(screen.getByLabelText(/Odometer|Starting/i), { target: { value: "1000" } });
      await tap("In person", "Next", "Next", "Next")(user);
    },
    save: "Start rental",
    shows: () => changedFrom("100 km a day, Rs 50 for each km over"),
  },
  {
    form: "Book a trip with the driver's own fee",
    screen: <BookTripScreen vehicleId="v1" today={today} onBack={none} onBooked={none} />,
    answers: { ...VEHICLE, "/api/driver": [driver("900000")] },
    read: "/api/driver",
    now: [driver("1000000")],
    open: tap("Next", /Choose driver/, "Sunil", "Next"),
    save: "Book trip",
    shows: () => changedFrom("Rs 9,000"),
  },
];

const HELD = /Try again before saving\.$/;
/** In the sheet or dialog, if it is one: what is behind that cannot be read. */
const front = () => {
  const dialogs = screen.queryAllByRole("dialog");
  return dialogs.length === 0 ? screen : within(dialogs[dialogs.length - 1] as HTMLElement);
};

test.each(FORMS)(
  "$form: waits for the read of the screen it was opened from, says why, and has the new figure after it",
  async (held) => {
    const user = userEvent.setup();
    const { state, get } = server({ ...held.answers });
    const write = vi.fn(() => new Promise<never>(() => undefined));
    const { queryClient } = renderWithProviders(
      held.screen,
      { get, post: write, patch: write, put: write },
      undefined,
      owner,
    );
    await held.open(user);
    const save = () => front().getByRole("button", { name: held.save });
    const readAgain = () => act(() => queryClient.refetchQueries());

    // Every other read of the screen fails, and it is not held.
    state.fails = (path) => path !== held.read;
    await readAgain();
    expect(front().queryByText(HELD)).toBeNull();
    expect(save()).toBeEnabled();

    state.fails = (path) => path === held.read;
    await readAgain();
    await waitFor(() => expect(save()).toBeDisabled());
    expect(front().getByText(HELD)).toBeVisible();
    await user.click(save());
    expect(write).not.toHaveBeenCalled();

    state.fails = (path) => path !== held.read;
    state.answers[held.read] = held.now;
    await readAgain();
    await waitFor(() => expect(save()).toBeEnabled());
    expect(front().queryByText(HELD)).toBeNull();
    held.shows();
  },
);

test.each(FORMS.filter(({ form }) => !/its confirm|Start|Book|settings/.test(form)))(
  "$form: opened when that read is already old, it is held",
  async (held) => {
    const user = userEvent.setup();
    const { state, get } = server({ ...held.answers });
    const { queryClient } = renderWithProviders(held.screen, { get }, undefined, owner);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    state.fails = (path) => path === held.read;
    await act(() => queryClient.refetchQueries());
    await held.open(user);
    expect(front().getByRole("button", { name: held.save })).toBeDisabled();
    expect(front().getByText(HELD)).toBeVisible();
  },
);

test("Renew paperwork from the menu is filled in from no read, and waits for none", async () => {
  const user = userEvent.setup();
  const paper = { docType: "insurance", expiryDate: "2026-09-01", reference: "A" };
  const { state, get } = server({ ...VEHICLE, "/api/vehicle/v1/document": [paper] });
  const { queryClient } = renderWithProviders(overview, { get }, undefined, owner);
  await tap("Vehicle actions", "Renew paperwork")(user);
  field(/^Reference/, "");
  state.fails = () => true;
  await act(() => queryClient.refetchQueries());
  expect(front().queryByText(HELD)).toBeNull();
  expect(await button("Save paperwork")).toBeEnabled();
});

test("Edit expense, of a cost corrected elsewhere: it closes, and the list says that one is voided", async () => {
  const user = userEvent.setup();
  const read = "/api/vehicle/v1/expense";
  const { state, get } = server({ ...VEHICLE, [read]: [cost("700000")] });
  const { queryClient } = renderWithProviders(overview, { get }, undefined, owner);
  await tap(/Rs 7,000/, "Edit")(user);
  expect(screen.getByRole("dialog")).toBeVisible();
  const voided = { voidedAt: "2026-08-09T04:00:00Z", voidedReason: "Wrong amount" };
  state.answers[read] = [
    { ...cost("900000"), id: "e2", replacesId: "e1" },
    { ...cost("700000"), ...voided },
  ];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText(/^1 voided/)).toBeVisible();
  expect(screen.getAllByText("Rs 9,000")).not.toHaveLength(0);
});

const GONE = "That due is no longer owed, so there is nothing to write off.";
const PAID = { ...due, settledMinor: "7000000", status: "paid" };

test.each([
  ["paid elsewhere", [PAID]],
  ["written off elsewhere", [{ ...due, writtenOffMinor: "7000000", status: "written_off" }]],
  ["no longer listed", []],
])("Write off, of a due that is %s: it closes, and the screen says why", async (_how, dues) => {
  const user = userEvent.setup();
  const { state, get } = server({ ...RENTAL });
  const { queryClient } = renderWithProviders(hub, { get }, undefined, owner);
  await tap(/Rs 70,000/, "Write off")(user);
  expect(screen.getByRole("dialog")).toBeVisible();
  state.answers["/api/lease/l1/obligation"] = dues;
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("status")).toHaveTextContent(GONE);
});

test("Write off, saved here, says nothing of the due being gone", async () => {
  const user = userEvent.setup();
  const { state, get } = server({ ...RENTAL });
  const post = vi.fn(() => {
    state.answers["/api/lease/l1/obligation"] = [{ ...due, status: "written_off" }];
    return Promise.resolve({ id: "w1" });
  });
  renderWithProviders(hub, { get, post: post as never }, undefined, owner);
  await tap(/Rs 70,000/, "Write off")(user);
  reason();
  await tap("Write off")(user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText(/Written off/)).toBeVisible();
  expect(screen.queryByText(GONE)).toBeNull();
});

describe("Write off, the person's own save", () => {
  const written = [{ ...due, writtenOffMinor: "7000000", status: "written_off" }];
  const DUES = "/api/lease/l1/obligation";

  /** Sent from the real sheet, and not answered yet. */
  async function sent(dues: unknown[] = [due]) {
    const user = userEvent.setup();
    const { state, get } = server({ ...RENTAL, [DUES]: dues });
    const answer = { ok: () => {}, lost: () => {}, refused: () => {} };
    const post = vi.fn(
      () =>
        new Promise((resolve, reject) => {
          answer.ok = () => resolve({ id: "w1" });
          answer.lost = () => reject(new NoAnswerError(MAY_HAVE_BEEN_SAVED));
          answer.refused = () => reject(new ApiError(409, "PERIOD_CLOSED", "Closed", "r"));
        }),
    );
    const { queryClient } = renderWithProviders(
      hub,
      { get, post: post as never },
      undefined,
      owner,
    );
    const openIt = tap(/Rs 70,000/, "Write off");
    await openIt(user);
    const sheet = screen.getByRole("dialog", { name: "Write off" });
    await user.type(within(sheet).getByLabelText("Reason"), "Left");
    await user.click(within(sheet).getByRole("button", { name: "Write off" }));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    const reread = async (dues: unknown[] = written) => {
      state.answers[DUES] = dues;
      await act(() => queryClient.refetchQueries());
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    };
    return { user, answer, sheet, reread, openIt };
  }

  test("the due goes from the list before the answer: the sheet stays as it is, closes at the answer, and no line", async () => {
    const { answer, sheet, reread } = await sent();
    await reread();
    expect(sheet).toBeVisible();
    expect(within(sheet).getByRole("button", { name: "Rs 70,000" })).toBeVisible();
    expect(sheet).not.toHaveTextContent("Changed since");
    answer.ok();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("no answer came, and the due has gone: it says that it may be their own", async () => {
    const { answer, reread } = await sent();
    answer.lost();
    await reread();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "That due is no longer owed. The write-off you sent may have been saved",
      ),
    );
  });

  const OWN = /^Your write-off was saved\. Nothing more is owed on that due\.$/;
  const NO_LINE = /no longer owed|Nothing more is owed/;
  /** Closed, and opened again, while it is on its way. */
  const reopened = async () => {
    const it = await sent();
    await it.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await it.openIt(it.user);
    return it;
  };

  test("closed and opened again before the answer: it says that their own was saved", async () => {
    const { answer, reread } = await reopened();
    answer.ok();
    await reread();
    expect(await screen.findByText(OWN)).toBeVisible();
  });

  test("the due had risen, and somebody else paid the rest: it says both, their own and why it closed", async () => {
    const { answer, reread } = await reopened();
    answer.ok();
    await reread([
      {
        ...due,
        amountMinor: "9000000",
        settledMinor: "2000000",
        writtenOffMinor: "7000000",
        status: "paid",
      },
    ]);
    expect(await screen.findByText(OWN)).toBeVisible();
  });

  const PART = [{ ...due, amountMinor: "9000000", writtenOffMinor: "7000000" }];

  test("their own left something owing: the sheet it was sent from closes as saved, and the due shows the rest", async () => {
    const { user, answer, reread } = await sent();
    await reread(PART);
    answer.ok();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(NO_LINE)).toBeNull();
    await tap(/Rs 90,000/, "Write off")(user);
    const sheet = await screen.findByRole("dialog", { name: "Write off" });
    expect(within(sheet).getByRole("button", { name: "Rs 20,000" })).toBeVisible();
  });

  test("their own left something owing, and the sheet had been opened again: it stays, with the rest", async () => {
    const { answer, reread } = await reopened();
    answer.ok();
    await reread(PART);
    const sheet = screen.getByRole("dialog", { name: "Write off" });
    expect(await within(sheet).findByRole("button", { name: "Rs 20,000" })).toBeVisible();
    expect(screen.queryByText(NO_LINE)).toBeNull();
  });

  test("theirs was refused, and somebody else wrote it off: it is not called theirs", async () => {
    const { answer, reread } = await sent();
    answer.refused();
    await reread();
    expect(await screen.findByText(GONE)).toBeVisible();
  });

  test("theirs was of another due: it is not called theirs", async () => {
    const other = { ...due, id: "o2", dueOn: "2026-02-12", effectiveDueOn: "2026-02-12" };
    const { user, answer, reread } = await sent([due, { ...other, amountMinor: "8000000" }]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await tap(/Rs 80,000/, "Write off")(user);
    answer.ok();
    await reread();
    expect(await screen.findByText(GONE)).toBeVisible();
  });

  test("theirs was saved before this sheet was opened, and the due was owed again since: it is not called theirs", async () => {
    const { user, answer, reread, openIt } = await sent();
    answer.ok();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await reread([due]);
    await openIt(user);
    await reread();
    expect(await screen.findByText(GONE)).toBeVisible();
  });
});

/** M-28: a figure that a read fills in again is not the person's entry; what they put in is. */
describe("signed out, with a sheet whose figures a read filled in again", () => {
  beforeAll(watchEntryFields);
  const lookAtAmount = (was: RegExp | string, pad: string) => async (user: UserEvent) => {
    await user.click(front().getByRole("button", { name: was }));
    await screen.findByRole("dialog", { name: pad });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: pad })).toBeNull());
  };
  const running = dailyLeaseRow("dl1", "2026-06-01", null, "Sunil Perera", "d1");
  const DAILY = "/api/vehicle/v1/daily-lease";

  interface Refilled extends Pick<Held, "form" | "screen" | "answers" | "read" | "now" | "open"> {
    look: (user: UserEvent) => Promise<unknown>;
    shows: string | RegExp;
    enter: (user: UserEvent) => Promise<unknown>;
    entered: () => unknown;
  }
  const of = (form: string): Held => {
    const held = FORMS.find((one) => one.form === form);
    if (held === undefined) throw new Error(form);
    return held;
  };
  const SHEETS: Refilled[] = [
    {
      ...of("Write off a due"),
      now: [{ ...due, amountMinor: "9000000" }],
      open: tap(/Rs 70,000/, "Write off"),
      look: lookAtAmount("Rs 70,000", "Amount"),
      shows: "Changed since you opened this: was Rs 70,000.",
      enter: (user) => user.type(screen.getByLabelText("Reason"), "Left"),
      entered: () => field("Reason", "Left"),
    },
    {
      ...of("Renew"),
      look: lookAtAmount("Rs 70,000", "New monthly amount"),
      shows: "Changed since you opened this: was Rs 70,000.",
      enter: async (user) => {
        await tap("More")(user);
        await user.type(screen.getByLabelText(/^Daily km limit/), "150");
      },
      entered: () => expect(screen.getByLabelText(/^Daily km limit/)).toHaveValue(150),
    },
    {
      ...of("Mark received"),
      look: lookAtAmount("Rs 20,000", "Received so far"),
      shows: "Changed since you opened this: was Rs 20,000.",
      enter: (user) => {
        const date = screen.getByLabelText(/^Received on/);
        fireEvent.change(date, { target: { value: "2026-08-04" } });
        return user.tab();
      },
      entered: () => [field(/^Received on/, "2026-08-04"), changedFrom("Rs 20,000")],
    },
    {
      ...of("Service interval"),
      look: async (user) => {
        await user.click(screen.getByLabelText(/^Kilometres between/));
        await user.tab();
      },
      shows: "Changed since you opened this: was 5000.",
      enter: async (user) => {
        await user.clear(screen.getByLabelText(/^Kilometres between/));
        await user.type(screen.getByLabelText(/^Kilometres between/), "6000");
      },
      entered: () => expect(screen.getByLabelText(/^Kilometres between/)).toHaveValue(6000),
    },
    {
      form: "Change the daily lease amount",
      screen: overview,
      answers: { "/api/vehicle/v1": { ...vehicle, arrangement: "B" }, [DAILY]: [running] },
      read: DAILY,
      now: [{ ...running, driverName: "Nimal Silva", effectiveTo: "2026-12-04" }],
      open: async (user) => {
        await screen.findByText(/^History · /);
        await tap("Vehicle actions", "Change the daily lease amount")(user);
      },
      look: lookAtAmount(/^Enter new daily lease amount/, "New daily lease amount"),
      shows: /Changed since you opened this: was Sunil Perera, running since/,
      enter: (user) => enterMoney(user, "New daily lease amount", "6"),
      entered: () => front().getByRole("button", { name: "Rs 0.06" }),
    },
  ];

  test.each(SHEETS.flatMap((sheet) => [false, true].map((enters) => ({ ...sheet, enters }))))(
    "$form, something entered: $enters",
    async ({ screen: page, answers, read, now, open, look, shows, enter, entered, enters }) => {
      const user = userEvent.setup();
      const { state, get, answer } = server({ ...answers });
      const { queryClient } = renderWithProviders(
        <AppShell shell="operate">{page}</AppShell>,
        { get },
        undefined,
        owner,
      );
      await open(user);
      await look(user);
      if (enters) await enter(user);
      state.answers[read] = now;
      const reread = async () => {
        await act(() =>
          queryClient.refetchQueries({ predicate: (q) => q.queryKey[0] !== "session" }),
        );
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      };
      await reread();
      if (!enters) expect(screen.getByRole("dialog")).toHaveTextContent(shows);
      answer.mockImplementation(() =>
        Promise.reject(new ApiError(401, "INVALID_TOKEN", "Invalid token", "r")),
      );
      await reread();
      expect(await screen.findByText("You've been signed out.")).toBeInTheDocument();
      expect(document.querySelector(".covered")).not.toBeNull();
      if (enters) entered();
      else await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
  );
});

test("the line that a due is no longer owed is put in once, and goes at the next tap", async () => {
  const user = userEvent.setup();
  const { state, get } = server({ ...RENTAL });
  const { queryClient } = renderWithProviders(hub, { get }, undefined, owner);
  await screen.findByRole("button", { name: /Rs 70,000/ });
  // In the page before it has anything to say, or a screen reader may not be told.
  const line = screen.getByRole("status");
  expect(line).toBeEmptyDOMElement();
  const told: string[] = [];
  const watcher = new MutationObserver(() => {
    told.push(`${line.closest("[aria-hidden=true]") !== null ? "hidden " : ""}${line.textContent}`);
  });
  watcher.observe(line, { childList: true, subtree: true, characterData: true });
  await tap(/Rs 70,000/, "Write off")(user);
  state.answers["/api/lease/l1/obligation"] = [PAID];
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(line).toHaveTextContent(GONE));
  state.answers["/api/lease/l1/obligation"] = [{ ...PAID }];
  await act(() => queryClient.refetchQueries());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(told).toEqual([GONE]);
  // Anything else on the screen.
  await user.click(screen.getByRole("heading", { level: 1 }));
  expect(line).toBeEmptyDOMElement();
  watcher.disconnect();
});
