import { asBusinessDate } from "@fleetsettle/shared";
import type {
  DriverResponse,
  PaperworkWarningRow,
  TripResponse,
  VehicleCalendarDay,
  VehicleDailyLeaseHistoryRow,
  VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { BookTripScreen } from "./BookTripScreen.js";

const today = asBusinessDate("2026-07-15");

const vehicle: VehicleResponse = {
  id: "v1",
  registration: "NC-1234",
  vehicleType: "Bus",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "B",
};

const driver: DriverResponse = {
  id: "d1",
  name: "Sunil Perera",
  mobile: null,
  driverDayFeeMinor: "300000",
  driverTripFeeMinor: "900000",
  licenceExpiry: null,
};

/** The one amount a daily lease has had since long before any day here. */
const atOneAmount = (dailyLeaseAmountMinor: string) => [
  { dailyLeaseAmountMinor, effectiveFrom: "2025-01-01", effectiveTo: null },
];

function baseGet(overrides: Record<string, unknown> = {}) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path]);
    if (path === "/api/vehicle/v1") return Promise.resolve(vehicle);
    if (path === "/api/customer") return Promise.resolve([]);
    if (path === "/api/driver") return Promise.resolve([driver]);
    if (path === "/api/home/paperwork-warnings") return Promise.resolve([]);
    if (path.startsWith("/api/vehicle/v1/calendar")) return Promise.resolve([]);
    if (path === "/api/vehicle/v1/daily-lease") return Promise.resolve([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  return get;
}

test("GAP-158: a vehicle set up for arrangement A reaches the ordinary form and can book, same as any other", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/vehicle/v1": { ...vehicle, arrangement: "A" } satisfies VehicleResponse,
  });
  const post = vi.fn().mockResolvedValue({ id: "t1" } satisfies Partial<TripResponse>);
  const onBooked = vi.fn();
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={onBooked} />,
    { get, post },
  );

  expect(await screen.findByText("Step 1 of 3 · Trip")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Book trip" }));

  await vi.waitFor(() => expect(onBooked).toHaveBeenCalledWith("t1"));
});

test("saves with just the vehicle and default dates — every other field is skippable (U-2)", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({ id: "t1" } satisfies Partial<TripResponse>);
  const onBooked = vi.fn();
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={onBooked} />,
    { get, post },
  );

  expect(await screen.findByRole("heading", { name: "NC-1234" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Book trip" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/trip", {
      vehicleId: "v1",
      startDate: today,
      endDate: today,
      asHold: false,
    }),
  );
  expect(onBooked).toHaveBeenCalledWith("t1");
});

test("GAP-7/ST-5: 'Hold instead' books the same trip as a tentative hold", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi
    .fn()
    .mockResolvedValue({ id: "t1", status: "hold" } satisfies Partial<TripResponse>);
  const onBooked = vi.fn();
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={onBooked} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Hold instead" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/trip",
      expect.objectContaining({ vehicleId: "v1", asHold: true }),
    ),
  );
  expect(onBooked).toHaveBeenCalledWith("t1");
});

test("picking a driver pre-fills his own trip fee, overridable", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({ id: "t1" });
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(await screen.findByRole("button", { name: "Choose driver (optional)" }));
  await user.click(screen.getByText("Sunil Perera"));

  // "Rs 9,000" is the driver's own driverTripFeeMinor, pre-filled, not typed.
  expect(await screen.findByText("Rs 9,000")).toBeInTheDocument();

  // AmountPad builds minor units from the right onto whatever it opened
  // with (§6.2) — one more digit on the pre-filled 900000 is 9000005, which
  // is enough to prove the field actually took the tap, not stuck immutably.
  await user.click(screen.getByRole("button", { name: "Rs 9,000" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Book trip" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/trip",
      expect.objectContaining({ driverId: "d1", driverFeeMinor: "9000005" }),
    ),
  );
});

test.each([
  ["with no last day", null],
  ["agreed to a last day (GAP-293)", "2026-07-15"],
])(
  "the confirm step warns how many days of a daily lease %s this booking pauses, and what they were worth",
  async (_, effectiveTo) => {
    const user = userEvent.setup();
    // A single-day trip (start === end, the wizard's own default) keeps this
    // test from having to drive the native date input — one day is enough to
    // prove the warning reads the calendar rather than being hardcoded.
    const days: VehicleCalendarDay[] = [
      {
        businessDate: "2026-07-15",
        arrangement: "B",
        sourceType: "daily_lease",
        sourceId: "dl1",
        isHold: false,
        dayRecordState: "open",
      },
    ];
    const paused: VehicleDailyLeaseHistoryRow = {
      id: "dl1",
      effectiveFrom: "2026-01-01",
      effectiveTo,
      dailyLeaseAmountMinor: "500000",
      amounts: atOneAmount("500000"),
      driverId: "d1",
      driverName: "Sunil Perera",
    };
    const over = { effectiveFrom: "2025-01-01", effectiveTo: "2025-12-31" };
    const dailyLeases = [
      {
        ...paused,
        ...over,
        id: "dl0",
        dailyLeaseAmountMinor: "300000",
        amounts: atOneAmount("300000"),
      },
      paused,
    ];
    const get = baseGet({
      "/api/vehicle/v1/calendar?from=2026-07-15&to=2026-07-15": days,
      "/api/vehicle/v1/daily-lease": dailyLeases,
    });
    renderWithProviders(
      <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
      { get, post: vi.fn() },
    );

    await user.click(await screen.findByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText(/pauses 1 day/)).toBeInTheDocument();
    expect(screen.getByText(/Rs 5,000/)).toBeInTheDocument();
  },
);

describe("GAP-314: a day already recorded is not paused, and its income stays", () => {
  const row = (over: Partial<VehicleCalendarDay>): VehicleCalendarDay => ({
    businessDate: "2026-07-15",
    arrangement: "B",
    sourceType: "daily_lease",
    sourceId: "next",
    isHold: false,
    dayRecordState: "open",
    ...over,
  });
  const recorded = row({ sourceId: "first", dayRecordState: "ran_paid_full" });
  const hold = row({
    arrangement: "C",
    sourceType: "trip",
    sourceId: "t9",
    isHold: true,
    dayRecordState: null,
  });
  /** Newest first, as the server sends them: Rs 7,000 a day now, Rs 5,000 with the driver before. */
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "next",
      effectiveFrom: "2026-07-13",
      effectiveTo: null,
      dailyLeaseAmountMinor: "700000",
      amounts: atOneAmount("700000"),
      driverId: "d2",
      driverName: "Kamal Silva",
    },
    {
      id: "first",
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-07-12",
      dailyLeaseAmountMinor: "500000",
      amounts: atOneAmount("500000"),
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  async function openConfirmStep(days: VehicleCalendarDay[]) {
    const user = userEvent.setup();
    const get = baseGet({
      "/api/vehicle/v1/calendar?from=2026-07-15&to=2026-07-15": days,
      "/api/vehicle/v1/daily-lease": dailyLeases,
    });
    renderWithProviders(
      <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
      { get, post: vi.fn() },
    );
    await user.click(await screen.findByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
  }

  test.each([
    ["a recorded day only", [recorded]],
    ["a hold and a recorded day", [hold, recorded]],
  ])("%s: no warning", async (_, days) => {
    await openConfirmStep(days);
    // Waits for the answers to arrive, and for no warning to follow them.
    await expect(screen.findByText(/pauses/)).rejects.toThrow();
  });

  test("one open day beside a recorded one: only the open day, at its own amount", async () => {
    await openConfirmStep([row({}), { ...recorded, businessDate: "2026-07-16" }]);
    expect(await screen.findByText(/pauses 1 day of/)).toHaveTextContent("Rs 7,000");
  });

  test("open days either side of a driver change: each at its own daily lease's amount", async () => {
    await openConfirmStep([row({ sourceId: "first" }), row({ businessDate: "2026-07-16" })]);
    expect(await screen.findByText(/pauses 2 days/)).toHaveTextContent("Rs 12,000");
  });

  // GAP-345: the calendar shows such a day as held, and the hold names whose it is.
  test("a day on hold is still the daily lease's, and a second hold on it is the same day", async () => {
    const held = { ...hold, heldDailyLeaseId: "next" };
    await openConfirmStep([
      held,
      { ...held, sourceId: "t10" },
      { ...held, businessDate: "2026-07-16", heldDailyLeaseId: "first" },
      row({ businessDate: "2026-07-17" }),
    ]);
    expect(await screen.findByText(/pauses 3 days of/)).toHaveTextContent("Rs 19,000");
  });

  test("a hold that names no daily lease: no warning", async () => {
    await openConfirmStep([hold]);
    await expect(screen.findByText(/pauses/)).rejects.toThrow();
  });

  test("a day with no card yet counts", async () => {
    await openConfirmStep([row({ dayRecordState: null })]);
    expect(await screen.findByText(/pauses 1 day of/)).toHaveTextContent("Rs 7,000");
  });

  test.each([
    ["reserved", row({ sourceId: "unknown" })],
    ["on hold", { ...hold, heldDailyLeaseId: "unknown" }],
  ])(
    "a day, %s, of a daily lease not in the list: the days are counted and no amount is said, never Rs 0 (W-56)",
    async (_, day) => {
      await openConfirmStep([day, row({ businessDate: "2026-07-16" })]);
      const warning = await screen.findByText(/pauses 2 days of/);
      expect(warning).not.toHaveTextContent("Rs");
      expect(warning).not.toHaveTextContent("income");
    },
  );
});

describe("GAP-315: an amount agreed from a later date", () => {
  const paused = (businessDate: string): VehicleCalendarDay => ({
    businessDate,
    arrangement: "B",
    sourceType: "daily_lease",
    sourceId: "dl1",
    isHold: false,
    dayRecordState: "open",
  });
  // Rs 5,000 a day until 15 Jul, Rs 6,000 from the 16th.
  const amounts = [
    { dailyLeaseAmountMinor: "500000", effectiveFrom: "2026-01-01", effectiveTo: "2026-07-15" },
    { dailyLeaseAmountMinor: "600000", effectiveFrom: "2026-07-16", effectiveTo: null },
  ];

  test.each([
    ["the last day before it", ["2026-07-15"], amounts, "Rs 5,000"],
    ["its first day", ["2026-07-16"], amounts, "Rs 6,000"],
    ["days either side of it", ["2026-07-15", "2026-07-16"], amounts, "Rs 11,000"],
    ["a day no amount covers: the sum is left unsaid", ["2026-07-16"], amounts.slice(0, 1), null],
    // A release puts the web out before the Worker: every day at the one amount given.
    ["an answer from before the list was sent", ["2026-07-15"], undefined, "Rs 5,000"],
  ])("%s", async (_, days, agreed, worth) => {
    const user = userEvent.setup();
    const row = {
      id: "dl1",
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "500000",
      ...(agreed !== undefined ? { amounts: agreed } : {}),
      driverId: "d1",
      driverName: "Sunil Perera",
    };
    const get = baseGet({
      "/api/vehicle/v1/calendar?from=2026-07-15&to=2026-07-15": days.map(paused),
      "/api/vehicle/v1/daily-lease": [row],
    });
    renderWithProviders(
      <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
      { get, post: vi.fn() },
    );
    await user.click(await screen.findByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const warning = await screen.findByText(/pauses \d days? of/);
    if (worth === null) expect(warning).not.toHaveTextContent("Rs");
    else expect(warning).toHaveTextContent(worth);
  });
});

test("a paperwork warning for this vehicle shows on the confirm step (F-10.1)", async () => {
  const user = userEvent.setup();
  const warnings: PaperworkWarningRow[] = [
    {
      subjectType: "vehicle",
      subjectId: "v1",
      subjectLabel: "NC-1234",
      docType: "insurance",
      expiryDate: "2026-08-01",
      isExpired: false,
    },
  ];
  const get = baseGet({ "/api/home/paperwork-warnings": warnings });
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
    { get, post: vi.fn() },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(await screen.findByText(/Insurance expires 2026-08-01/)).toBeInTheDocument();
});

test("GAP-101 (Mode 3): a failed paperwork read shows a warning on the confirm step, never silently nothing", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  get.mockImplementation((path: string) => {
    if (path === "/api/home/paperwork-warnings") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/vehicle/v1") return Promise.resolve(vehicle);
    if (path === "/api/customer") return Promise.resolve([]);
    if (path === "/api/driver") return Promise.resolve([driver]);
    if (path.startsWith("/api/vehicle/v1/calendar")) return Promise.resolve([]);
    if (path === "/api/vehicle/v1/daily-lease") return Promise.resolve([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
    { get, post: vi.fn() },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(await screen.findByText("Couldn't check this vehicle's paperwork.")).toBeInTheDocument();
});

test("GAP-44/INV-1: a double-booked conflict opens a Dialog naming the conflict, and 'Use <date>' retries with the suggested dates", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const details = {
    conflict: {
      sourceType: "trip",
      from: "2026-07-15",
      to: "2026-07-15",
      holderLabel: "R. Perera",
      destination: "Kandy",
    },
    nextFreeFrom: "2026-07-16",
  };
  const post = vi
    .fn()
    .mockRejectedValueOnce(
      new ApiError(409, "VEHICLE_DOUBLE_BOOKED", "already allocated", "req-1", details),
    )
    .mockResolvedValueOnce({ id: "t1" } satisfies Partial<TripResponse>);
  const onBooked = vi.fn();
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={onBooked} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Book trip" }));

  expect(await screen.findByText("Vehicle is already booked")).toBeInTheDocument();
  expect(
    screen.getByText(
      "NC-1234 is on a trip from 15 Jul 2026 to 15 Jul 2026 — Kandy, for R. Perera.",
    ),
  ).toBeInTheDocument();
  // The bare mutation.error.message line is the fallback for every other
  // 409 — this one gets the Dialog instead, never both at once.
  expect(screen.queryByText("already allocated")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Use 16 Jul 2026" }));
  expect(screen.queryByText("Vehicle is already booked")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Book trip" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenLastCalledWith(
      "/api/trip",
      expect.objectContaining({ startDate: "2026-07-16", endDate: "2026-07-16" }),
    ),
  );
  expect(onBooked).toHaveBeenCalledWith("t1");
});

test("GAP-44: no nextFreeFrom (the lookahead window found nothing) falls back to a plain OK, not a false suggestion", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const details = {
    conflict: {
      sourceType: "daily_lease",
      from: "2026-01-01",
      to: null,
      holderLabel: "an unnamed driver",
      destination: null,
    },
    nextFreeFrom: null,
  };
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(409, "VEHICLE_DOUBLE_BOOKED", "already allocated", "req-1", details),
    );
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Book trip" }));

  expect(await screen.findByText("Vehicle is already booked")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Use / })).not.toBeInTheDocument();
});

test("GAP-101 (Mode 3): a failed calendar read shows a warning that the pause impact couldn't be checked, never a silent 'nothing paused'", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockImplementation((path: string) => {
    if (path.startsWith("/api/vehicle/v1/calendar")) {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/vehicle/v1") return Promise.resolve(vehicle);
    if (path === "/api/customer") return Promise.resolve([]);
    if (path === "/api/driver") return Promise.resolve([driver]);
    if (path === "/api/home/paperwork-warnings") return Promise.resolve([]);
    if (path === "/api/vehicle/v1/daily-lease") return Promise.resolve([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  renderWithProviders(
    <BookTripScreen vehicleId="v1" today={today} onBack={() => {}} onBooked={() => {}} />,
    { get, post: vi.fn() },
  );

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(
    await screen.findByText("Couldn't check whether this pauses a daily lease."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/pauses \d+ day/)).not.toBeInTheDocument();
});
