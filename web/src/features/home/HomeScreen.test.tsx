import { businessToday, addDays } from "@fleetsettle/shared";
import type {
  ActiveDailyLeaseRow,
  DepositReleaseRow,
  InProgressTripRow,
  PaperworkWarningRow,
  ReceivableRow,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, onTestFinished, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { HomeScreen } from "./HomeScreen.js";

/**
 * GAP-183 gave `HomeScreen` three more navigation props. A factory, not a
 * shared object — `vi.fn()` mocks accumulate calls, so one instance reused
 * across tests would let an assertion pass on a *previous* test's click.
 * Tests that care about a particular handler override it after the spread.
 */
function homeNavProps() {
  return {
    onSelectVehicle: vi.fn(),
    onSelectTrip: vi.fn(),
    onSelectParty: vi.fn(),
    onOpenDepositReleases: vi.fn(),
  };
}

const today = businessToday();

function formatTestHomeDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Matches `HomeScreen.tsx`'s own private `formatShortDate` — no weekday, unlike `formatTestHomeDate` above. */
function formatTestShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Every path this screen never asks about resolves to empty, so a test only
 * has to say what it cares about. `ConfirmDayCard` (used by both item 3 and
 * item 4) additionally fetches `GET /api/daily-lease/{id}` for its own rate
 * lookup — every fixture in this file uses "500000" for that rate, so one
 * generic fallback covers all of them without a per-id map.
 */
function baseGet(overrides: Record<string, unknown> = {}) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path]);
    if (path.startsWith("/api/day-record/")) {
      return Promise.reject(new ApiError(404, "NOT_FOUND", "not yet confirmed", "req-1"));
    }
    if (path.startsWith("/api/daily-lease/")) {
      return Promise.resolve({
        id: path.split("/").pop(),
        vehicleId: "v1",
        driverId: "d1",
        patternType: "every_day",
        patternWeekdays: null,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        dailyLeaseAmountMinor: "500000",
      });
    }
    return Promise.resolve([]);
  });
  return get;
}

test("nothing outstanding renders the empty state, not a blank screen", async () => {
  const get = baseGet();
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Nothing needs you today")).toBeInTheDocument();
  expect(screen.getByText(formatTestHomeDate(today))).toBeInTheDocument();
});

test("GAP-126: the empty state waits for the Home reads to answer, never standing in for loading", async () => {
  let resolveVehicles: ((value: ActiveDailyLeaseRow[]) => void) | undefined;
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/daily-lease") {
      return new Promise<ActiveDailyLeaseRow[]>((resolve) => {
        resolveVehicles = resolve;
      });
    }
    if (path.startsWith("/api/day-record/")) {
      return Promise.reject(new ApiError(404, "NOT_FOUND", "not yet confirmed", "req-1"));
    }
    return Promise.resolve([]);
  });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Loading…")).toBeInTheDocument();
  expect(screen.queryByText("Nothing needs you today")).not.toBeInTheDocument();

  resolveVehicles?.([]);

  expect(await screen.findByText("Nothing needs you today")).toBeInTheDocument();
});

test("GAP-101: one failed read shows its own failure notice and never renders the empty state, while the section that succeeded still renders", async () => {
  const receivables: ReceivableRow[] = [
    {
      partyType: "customer",
      partyId: "c1",
      partyName: "Perera Tours",
      outstandingMinor: "1500000",
      oldestDueOn: "2026-07-01",
    },
  ];
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/home/paperwork-warnings") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/reports/receivables") return Promise.resolve(receivables);
    if (path.startsWith("/api/day-record/")) {
      return Promise.reject(new ApiError(404, "NOT_FOUND", "not yet confirmed", "req-1"));
    }
    return Promise.resolve([]);
  });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Rent due · 1")).toBeInTheDocument();
  expect(screen.getByText("Something went wrong loading paperwork warnings.")).toBeInTheDocument();
  expect(screen.queryByText("Nothing needs you today")).not.toBeInTheDocument();
});

test("GAP-101: every read failing shows a failure notice per section, never 'Nothing needs you today' — the false-empty state this item exists to close", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(
    await screen.findByText("Something went wrong loading paperwork warnings."),
  ).toBeInTheDocument();
  expect(screen.getByText("Something went wrong loading today's vehicles.")).toBeInTheDocument();
  expect(
    screen.getByText("Something went wrong loading earlier unconfirmed days."),
  ).toBeInTheDocument();
  expect(screen.getByText("Something went wrong loading rent due.")).toBeInTheDocument();
  expect(screen.getByText("Something went wrong loading deposits to release.")).toBeInTheDocument();
  expect(screen.getByText("Something went wrong loading trips in progress.")).toBeInTheDocument();
  expect(screen.queryByText("Nothing needs you today")).not.toBeInTheDocument();
});

test("GAP-138: a rent-due row not yet due reads 'Due on', never 'Due since'", async () => {
  const receivables: ReceivableRow[] = [
    {
      partyType: "customer",
      partyId: "c1",
      partyName: "Future Customer",
      outstandingMinor: "300000",
      oldestDueOn: addDays(today, 3),
    },
    {
      partyType: "customer",
      partyId: "c2",
      partyName: "Overdue Customer",
      outstandingMinor: "150000",
      oldestDueOn: addDays(today, -3),
    },
  ];
  const get = baseGet({ "/api/reports/receivables": receivables });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Future Customer")).toBeInTheDocument();
  expect(screen.getByText(`Due on ${formatTestShortDate(addDays(today, 3))}`)).toBeInTheDocument();
  expect(
    screen.getByText(`Due since ${formatTestShortDate(addDays(today, -3))}`),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(`Due since ${formatTestShortDate(addDays(today, 3))}`),
  ).not.toBeInTheDocument();
});

test("a paperwork warning renders as an alert strip, styled by isExpired, with a vehicle action but not a driver one", async () => {
  const warnings: PaperworkWarningRow[] = [
    {
      subjectType: "vehicle",
      subjectId: "v1",
      subjectLabel: "CAB-1234",
      docType: "insurance",
      expiryDate: "2026-08-10",
      isExpired: false,
    },
    {
      subjectType: "driver",
      subjectId: "d1",
      subjectLabel: "Nimal",
      docType: "licence",
      expiryDate: "2026-07-20",
      isExpired: true,
    },
  ];
  const onSelectVehicle = vi.fn();
  const user = userEvent.setup();
  const get = baseGet({ "/api/home/paperwork-warnings": warnings });
  renderWithProviders(<HomeScreen {...homeNavProps()} onSelectVehicle={onSelectVehicle} />, {
    get,
  });

  const vehicleAlert = await screen.findByText(/CAB-1234 — Insurance expires 10 Aug/);
  expect(vehicleAlert).toBeInTheDocument();
  expect(screen.getByText(/Nimal — Licence expired 20 Jul/)).toBeInTheDocument();

  const alerts = screen.getAllByRole("alert");
  expect(alerts).toHaveLength(2);

  await user.click(screen.getByRole("button", { name: "View vehicle" }));
  expect(onSelectVehicle).toHaveBeenCalledWith("v1");
  // The driver-subject strip has no action — nowhere to navigate yet (Web-P4).
  expect(screen.getAllByRole("button", { name: "View vehicle" })).toHaveLength(1);
});

test("one vehicle running today renders its card directly, elevated, no summary row", async () => {
  const leases: ActiveDailyLeaseRow[] = [
    {
      id: "dl1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-1111",
      vehicleType: "Bus",
      driverId: "d1",
      driverName: "Sunil",
      dailyLeaseAmountMinor: "500000",
    },
  ];
  const get = baseGet({ "/api/daily-lease": leases });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Expected from Sunil")).toBeInTheDocument();
  expect(screen.queryByText(/vehicles running today/)).not.toBeInTheDocument();
});

test("four or more vehicles collapse to a summary row, which expands to the full stack on tap", async () => {
  const user = userEvent.setup();
  const leases: ActiveDailyLeaseRow[] = ["CAB-1", "CAB-2", "CAB-3", "CAB-4"].map((reg, index) => {
    const n = String(index);
    return {
      id: `dl${n}`,
      vehicleId: `v${n}`,
      vehicleRegistration: reg,
      vehicleType: "Bus",
      driverId: `d${n}`,
      driverName: `Driver ${n}`,
      dailyLeaseAmountMinor: "500000",
    };
  });
  const get = baseGet({ "/api/daily-lease": leases });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Expected")).toBeInTheDocument();
  expect(screen.getByText("4 vehicles today")).toBeInTheDocument();
  expect(await screen.findByText("4 vehicles running today")).toBeInTheDocument();
  expect(screen.getAllByText("Rs 20,000")).toHaveLength(2);
  expect(screen.queryByText("Expected from Driver 0")).not.toBeInTheDocument();

  await user.click(screen.getByText("4 vehicles running today"));

  expect(await screen.findByText("Expected from Driver 0")).toBeInTheDocument();
  expect(screen.getByText("Expected from Driver 3")).toBeInTheDocument();
});

test("earlier unconfirmed days render inside a collapsible section, each its own confirmable card", async () => {
  const rows: UnconfirmedDayRecordRow[] = [
    {
      id: "dr1",
      dailyLeaseId: "dl1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-1111",
      driverId: "d1",
      driverName: "Sunil",
      businessDate: addDays(today, -5),
      expectedMinor: "500000",
    },
  ];
  const get = baseGet({ "/api/day-record": rows });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
  expect(await screen.findByText("Expected from Sunil")).toBeInTheDocument();
});

test("F-4.6/GAP-2: two or more waiting days on one lease collapse into a single Confirm-all card, not one per day", async () => {
  const user = userEvent.setup();
  const rows: UnconfirmedDayRecordRow[] = [
    {
      id: "dr1",
      dailyLeaseId: "dl1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-1111",
      driverId: "d1",
      driverName: "Sunil",
      businessDate: addDays(today, -3),
      expectedMinor: "500000",
    },
    {
      id: "dr2",
      dailyLeaseId: "dl1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-1111",
      driverId: "d1",
      driverName: "Sunil",
      businessDate: addDays(today, -1),
      expectedMinor: "500000",
    },
  ];
  const post = vi.fn().mockResolvedValue({
    confirmed: [],
    totalReceivedMinor: "1000000",
  });
  const get = baseGet({ "/api/day-record": rows });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, {
    get,
    post,
  });

  expect(await screen.findByText("Earlier days · 2")).toBeInTheDocument();
  expect(screen.getByText("CAB-1111 · Sunil")).toBeInTheDocument();
  // Rs 10,000 total, not two separate Rs 5,000 cards.
  expect(screen.getByText("Rs 10,000")).toBeInTheDocument();
  expect(screen.queryByText("Expected from Sunil")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Confirm all 2 at expected amount" }));

  // GAP-262: the request names the exact dates the stack showed, so a stale
  // Home cannot record a day the person never saw.
  expect(post).toHaveBeenCalledWith("/api/day-record/dl1/confirm-week", {
    dates: [addDays(today, -3), addDays(today, -1)],
  });
});

test("rent due shows only customer obligations, never a driver's arrears (that's the driver's own two-balance screen)", async () => {
  const receivables: ReceivableRow[] = [
    {
      partyType: "customer",
      partyId: "c1",
      partyName: "Perera Tours",
      outstandingMinor: "1500000",
      oldestDueOn: "2026-07-01",
    },
    {
      partyType: "driver",
      partyId: "d1",
      partyName: "Sunil",
      outstandingMinor: "200000",
      oldestDueOn: "2026-07-01",
    },
  ];
  const get = baseGet({ "/api/reports/receivables": receivables });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  expect(await screen.findByText("Rent due · 1")).toBeInTheDocument();
  expect(screen.getByText("Perera Tours")).toBeInTheDocument();
  expect(screen.queryByText("Sunil")).not.toBeInTheDocument();
});

test("deposits to release and trips in progress each render in their own section, and a trip is tappable", async () => {
  const user = userEvent.setup();
  const onSelectTrip = vi.fn();
  const deposits: DepositReleaseRow[] = [
    {
      depositId: "dep1",
      partyType: "customer",
      partyId: "c1",
      partyName: "Perera Tours",
      holdReleaseDate: "2026-07-01",
      heldMinor: "5000000",
    },
  ];
  const trips: InProgressTripRow[] = [
    {
      id: "t1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-9999",
      customerId: "c1",
      customerName: "Perera Tours",
      driverId: null,
      driverName: null,
      startDate: "2026-08-01",
      endDate: "2026-08-03",
      destination: "Kandy",
    },
  ];
  const get = baseGet({
    "/api/home/deposit-releases": deposits,
    "/api/trip": trips,
  });
  renderWithProviders(<HomeScreen {...homeNavProps()} onSelectTrip={onSelectTrip} />, {
    get,
  });

  expect(await screen.findByText("Deposits to release · 1")).toBeInTheDocument();
  expect(screen.getByText("Trips in progress · 1")).toBeInTheDocument();
  expect(screen.getByText("CAB-9999")).toBeInTheDocument();
  expect(screen.getByText("Kandy · 1 Aug–3 Aug")).toBeInTheDocument();
  expect(screen.getByText("Open")).toBeInTheDocument();

  await user.click(screen.getByText("CAB-9999"));
  expect(onSelectTrip).toHaveBeenCalledWith("t1");
});

/**
 * GAP-183. The bell's summary sheet listed three rows that had a real
 * destination and no way to reach it — the sheet read as a menu whose
 * entries did nothing. Each row that has somewhere to go is now a real
 * button, and the two rows that never had a destination stay inert rather
 * than announcing an action they cannot perform.
 */
/**
 * Corrected after review: this row first pointed at the receivables report,
 * but "Rent due" counts **customers only** (driver arrears show elsewhere on
 * Home) while that report lists every party type — so the figure on the row
 * could not match the screen it opened. It now scrolls to the section it
 * actually summarises, where the two agree by construction.
 */
test("GAP-183: the bell's rent-due row closes the sheet and scrolls to the section it summarises", async () => {
  const user = userEvent.setup();
  // jsdom implements no scrollIntoView at all, so this both stubs it and is
  // the assertion — without the stub the click would throw rather than fail.
  //
  // Restored when the test finishes: this is a mutation of a global
  // prototype, and four tests run after this one in this file. Leaving it in
  // place would let a later test's click on the "Earlier days" row scroll
  // silently instead of exercising the guard — a stub that makes a *later*
  // test pass is worse than no stub.
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "scrollIntoView",
  );
  const scrollIntoView = vi.fn();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: scrollIntoView,
  });
  onTestFinished(() => {
    if (originalScrollIntoView) {
      Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
    } else {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  const receivables: ReceivableRow[] = [
    {
      partyType: "customer",
      partyId: "c1",
      partyName: "Overdue Customer",
      outstandingMinor: "150000",
      oldestDueOn: addDays(today, -3),
    },
  ];
  const get = baseGet({ "/api/reports/receivables": receivables });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  await user.click(await screen.findByRole("button", { name: /What needs attention/ }));
  await user.click(await screen.findByRole("button", { name: /Rent due/ }));

  expect(scrollIntoView).toHaveBeenCalledOnce();
  // The sheet closes on the way — the row is a navigation aid, not a toggle.
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: /Rent due/ })).not.toBeInTheDocument();
  });
});

test("GAP-183: the bell's deposits row opens the deposit-releases list", async () => {
  const user = userEvent.setup();
  const releases: DepositReleaseRow[] = [
    {
      depositId: "d1",
      partyType: "driver",
      partyId: "dr1",
      partyName: "Ruwan",
      holdReleaseDate: addDays(today, -2),
      heldMinor: "2500000",
    },
  ];
  const get = baseGet({ "/api/home/deposit-releases": releases });
  const nav = homeNavProps();
  renderWithProviders(<HomeScreen {...nav} />, { get });

  await user.click(await screen.findByRole("button", { name: /What needs attention/ }));
  await user.click(await screen.findByRole("button", { name: /Deposits to release/ }));

  expect(nav.onOpenDepositReleases).toHaveBeenCalledOnce();
});

test("GAP-183: a rent-due card on Home opens that party's own detail", async () => {
  const user = userEvent.setup();
  const receivables: ReceivableRow[] = [
    {
      partyType: "customer",
      partyId: "c1",
      partyName: "Overdue Customer",
      outstandingMinor: "150000",
      oldestDueOn: addDays(today, -3),
    },
  ];
  const get = baseGet({ "/api/reports/receivables": receivables });
  const nav = homeNavProps();
  renderWithProviders(<HomeScreen {...nav} />, { get });

  await user.click(await screen.findByRole("button", { name: /Overdue Customer/ }));
  expect(nav.onSelectParty).toHaveBeenCalledWith("customer", "c1");
});

test("GAP-183: a deposit-release card on Home opens the party the money is owed back to", async () => {
  const user = userEvent.setup();
  const releases: DepositReleaseRow[] = [
    {
      depositId: "d1",
      partyType: "driver",
      partyId: "dr1",
      partyName: "Ruwan",
      holdReleaseDate: addDays(today, -2),
      heldMinor: "2500000",
    },
  ];
  const get = baseGet({ "/api/home/deposit-releases": releases });
  const nav = homeNavProps();
  renderWithProviders(<HomeScreen {...nav} />, { get });

  await user.click(await screen.findByRole("button", { name: /Ruwan/ }));
  expect(nav.onSelectParty).toHaveBeenCalledWith("driver", "dr1");
});

test("GAP-183: a bell row with no destination stays inert rather than looking tappable", async () => {
  const user = userEvent.setup();
  const trips: InProgressTripRow[] = [
    {
      id: "t1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-1234",
      customerId: "c1",
      customerName: "Someone",
      driverId: null,
      driverName: null,
      destination: null,
      startDate: addDays(today, -1),
      endDate: addDays(today, 1),
    },
  ];
  const get = baseGet({ "/api/trip": trips });
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });

  await user.click(await screen.findByRole("button", { name: /What needs attention/ }));
  // The row renders — but as text, never as a control that does nothing.
  expect(await screen.findByText("Trips in progress")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Trips in progress/ })).not.toBeInTheDocument();
});

/** Where the rent section goes at `lg` is one class on the grid (M-47); jsdom has no layout to measure. */
async function waitingWorkGrid(get: ReturnType<typeof baseGet>): Promise<HTMLElement | null> {
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get });
  return (await screen.findByRole("complementary", { name: "Waiting work" })).parentElement;
}

const oneRentRow: ReceivableRow[] = [
  {
    partyType: "customer",
    partyId: "c1",
    partyName: "Perera Tours",
    outstandingMinor: "1500000",
    oldestDueOn: "2026-07-01",
  },
];

test.each(["/api/home/paperwork-warnings", "/api/daily-lease", "/api/day-record"])(
  "M-47: a failed %s keeps waiting work beside its notice, not under it",
  async (failing) => {
    const get = baseGet({ "/api/reports/receivables": oneRentRow });
    const answer = get.getMockImplementation();
    get.mockImplementation((path: string) =>
      path === failing
        ? Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"))
        : (answer?.(path) as Promise<unknown>),
    );
    const grid = await waitingWorkGrid(get);
    expect(await screen.findByText(/^Something went wrong loading/)).toBeInTheDocument();
    expect(grid).not.toHaveClass("lg:*:col-start-1");
  },
);

const oneAlert: PaperworkWarningRow = {
  subjectType: "vehicle",
  subjectId: "v1",
  subjectLabel: "CAB-1234",
  docType: "insurance",
  expiryDate: "2026-07-20",
  isExpired: true,
};
const oneBusToday: ActiveDailyLeaseRow = {
  id: "dl1",
  vehicleId: "v1",
  vehicleRegistration: "CAB-1111",
  vehicleType: "Bus",
  driverId: "d1",
  driverName: "Nimal",
  dailyLeaseAmountMinor: "500000",
};

test.each([
  { what: "one alert", path: "/api/home/paperwork-warnings", row: oneAlert, bell: 2, buses: "0" },
  { what: "one bus today", path: "/api/daily-lease", row: oneBusToday, bell: 1, buses: "1" },
])("M-47: $what keeps waiting work beside it", async ({ path, row, bell, buses }) => {
  const grid = await waitingWorkGrid(
    baseGet({ "/api/reports/receivables": oneRentRow, [path]: [row] }),
  );
  // Every primary read has answered: a pending one would keep it beside by itself.
  await screen.findByRole("button", { name: new RegExp(`\\(${bell.toString()} items? need`) });
  await screen.findByText(new RegExp(`^${buses} vehicles? today$`));
  expect(grid).not.toHaveClass("lg:*:col-start-1");
});

test("M-47: with nothing to do, waiting work takes the primary column once every read has answered", async () => {
  const grid = await waitingWorkGrid(baseGet({ "/api/reports/receivables": oneRentRow }));
  await waitFor(() => expect(grid).toHaveClass("lg:*:col-start-1"));
});

test("M-47: two days of one lease keep waiting work beside them", async () => {
  const day = (id: string, daysAgo: number): UnconfirmedDayRecordRow => ({
    id,
    dailyLeaseId: "dl1",
    vehicleId: "v1",
    vehicleRegistration: "CAB-1111",
    driverId: "d1",
    driverName: "Nimal",
    businessDate: addDays(today, -daysAgo),
    expectedMinor: "500000",
  });
  const grid = await waitingWorkGrid(
    baseGet({
      "/api/reports/receivables": oneRentRow,
      "/api/day-record": [day("dr1", 2), day("dr2", 1)],
    }),
  );
  expect(await screen.findByText("Confirm all 2 at expected amount")).toBeInTheDocument();
  expect(grid).not.toHaveClass("lg:*:col-start-1");
});

const oneDeposit: DepositReleaseRow = {
  depositId: "dep1",
  partyType: "customer",
  partyId: "c1",
  partyName: "Perera Tours",
  holdReleaseDate: "2026-07-01",
  heldMinor: "5000000",
};
const oneTrip: InProgressTripRow = {
  id: "t1",
  vehicleId: "v3",
  vehicleRegistration: "CAB-9999",
  customerId: "c1",
  customerName: "Perera Tours",
  driverId: null,
  driverName: null,
  startDate: "2026-08-01",
  endDate: "2026-08-03",
  destination: "Kandy",
};

test.each([
  { path: "/api/reports/receivables", row: oneRentRow[0], heading: "Rent due · 1" },
  { path: "/api/home/deposit-releases", row: oneDeposit, heading: "Deposits to release · 1" },
  { path: "/api/trip", row: oneTrip, heading: "Trips in progress · 1" },
])("M-47: $heading alone is enough to show waiting work", async ({ path, row, heading }) => {
  const grid = await waitingWorkGrid(baseGet({ [path]: [row] }));
  expect(grid).toContainElement(screen.getByText(heading));
});

test("M-47: the empty message is centred across both columns", async () => {
  renderWithProviders(<HomeScreen {...homeNavProps()} />, { get: baseGet() });
  const message = await screen.findByText("Nothing needs you today");
  expect(message.closest(".lg\\:col-span-2")).not.toBeNull();
});
