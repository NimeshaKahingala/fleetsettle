import type {
  ExpenseListRow,
  IncidentResponse,
  VehicleDailyLeaseHistoryRow,
  VehicleDocumentResponse,
  VehicleLeaseHistoryRow,
  VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { addDays, businessToday } from "@fleetsettle/shared";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  chooseAction,
  editOneField,
  expectActionsAbsent,
  linkedDriverMe,
  withHistory,
} from "../../test/entityActions.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { VehicleOverviewScreen } from "./VehicleOverviewScreen.js";

const baseVehicle: VehicleResponse = {
  id: "v1",
  registration: "CAB-1234",
  vehicleType: "Bus",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "B",
};

/** Every scoped read this screen fetches (`document`/`expense`/`lease`/`daily-lease`) defaults to empty, so a test only has to say what it cares about — the same convention `HomeScreen.test.tsx`'s own `baseGet` already established. */
function baseGet(overrides: Record<string, unknown> = {}) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path]);
    if (path === "/api/vehicle/v1") return Promise.resolve(baseVehicle);
    return Promise.resolve([]);
  });
  return get;
}

test("renders the vehicle's fields once loaded", async () => {
  const get = baseGet();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Bus")).toBeInTheDocument();
  expect(screen.getByText("Daily lease")).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith("/api/vehicle/v1");
});

test("F-3.5/GAP-68: the maintenance prompt shows only when due, informational only", async () => {
  const get = baseGet({
    "/api/vehicle/v1": {
      ...baseVehicle,
      serviceIntervalKm: 5000,
      maintenance: { kmSinceLastServiceKm: 6200, due: true },
    },
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(
    await screen.findByText("Due for servicing — 6,200 km since the last one"),
  ).toBeInTheDocument();
});

test("F-3.5/GAP-68: no prompt when not due, even with an interval set", async () => {
  const get = baseGet({
    "/api/vehicle/v1": {
      ...baseVehicle,
      serviceIntervalKm: 5000,
      maintenance: { kmSinceLastServiceKm: 1200, due: false },
    },
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Bus")).toBeInTheDocument();
  expect(screen.queryByText(/Due for servicing/)).toBeNull();
});

/**
 * GAP-217: asserts `patch`, not `post` — the route is PATCH-only
 * (route-defs/vehicle.ts), and the previous version of this test mocked and
 * asserted on `post`, which let a real 404 against the live API pass here.
 */
test("F-3.5/GAP-68: Service interval, via the Vehicle actions menu, opens the sheet and saves", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const patch = vi.fn().mockResolvedValue({ ...baseVehicle, serviceIntervalKm: 8000 });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, patch },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Service interval" }));
  await user.type(screen.getByLabelText("Kilometres between services (optional)"), "8000");
  await user.click(screen.getByRole("button", { name: "Save service interval" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/vehicle/v1/service-interval", {
      serviceIntervalKm: 8000,
    }),
  );
});

test("GAP-225: Mark unavailable, via the Vehicle actions menu, opens F-1.10's sheet without a trip to the calendar screen first", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({
    id: "u1",
    vehicleId: "v1",
    reason: "service",
    unavailableFrom: "2026-08-08",
    unavailableTo: null,
    note: null,
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  // The action-sheet menu item and the opened sheet's own submit button
  // share the exact label ("Mark unavailable") — findAllByRole below picks
  // the second, once the menu has closed and only the sheet's own button
  // remains.
  await user.click(await screen.findByRole("button", { name: "Mark unavailable" }));
  const submitButtons = await screen.findAllByRole("button", { name: "Mark unavailable" });
  await user.click(submitButtons[submitButtons.length - 1] as HTMLElement);

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/vehicle/v1/unavailability",
      expect.objectContaining({ reason: "service" }),
    ),
  );
});

test("GAP-146: Archive vehicle posts from the vehicle's own actions", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({ ...baseVehicle, lifecycle: "archived" });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  expect(await screen.findByText("Active")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Archive vehicle" }));
  expect(await screen.findByText("Archive vehicle?")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Archive vehicle" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/api/vehicle/v1/archive", {}));
});

test("GAP-146: Unarchive vehicle posts from the vehicle's own actions", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/vehicle/v1": { ...baseVehicle, lifecycle: "archived" },
  });
  const post = vi.fn().mockResolvedValue({ ...baseVehicle, lifecycle: "active" });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  expect(await screen.findByText("Archived")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Unarchive vehicle" }));
  expect(await screen.findByText("Unarchive vehicle?")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Unarchive vehicle" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/api/vehicle/v1/unarchive", {}));
});

test("F-1.2/GAP-146: Change arrangement, via the Vehicle actions menu, opens the sheet and saves", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    id: "11111111-1111-1111-1111-111111111111",
    vehicleId: "v1",
    arrangement: "C",
    effectiveFrom: businessToday(),
    effectiveTo: null,
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get: baseGet(), post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Change arrangement" }));
  await user.selectOptions(screen.getByLabelText("New arrangement"), "C");
  await user.click(screen.getByRole("button", { name: "Change arrangement" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/vehicle/v1/arrangement", {
      arrangement: "C",
      effectiveFrom: businessToday(),
    }),
  );
});

test("GAP-101: a failed vehicle read shows a failure notice, never an eternal spinner", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Something went wrong loading this vehicle.")).toBeInTheDocument();
});

test("GAP-101: a failed paperwork read shows a failure notice rather than a silently missing Paperwork section", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/vehicle/v1/document") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/vehicle/v1") return Promise.resolve(baseVehicle);
    return Promise.resolve([]);
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Something went wrong loading paperwork.")).toBeInTheDocument();
});

test("the calendar action, via the Vehicle actions menu, calls onViewCalendar", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const onViewCalendar = vi.fn();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={onViewCalendar}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "View calendar" }));

  expect(onViewCalendar).toHaveBeenCalledOnce();
});

test("Report incident, via the Vehicle actions menu, opens the sheet and onSelectIncident lands on the new one", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({
    id: "inc1",
    vehicleId: "v1",
    leaseId: null,
    status: "open",
    occurredOn: "2026-08-04",
    description: null,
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
  const onSelectIncident = vi.fn();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={onSelectIncident}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Report incident" }));
  await user.click(await screen.findByRole("button", { name: "Report incident" }));

  expect(post).toHaveBeenCalledWith("/api/incident", expect.objectContaining({ vehicleId: "v1" }));
  await vi.waitFor(() => {
    expect(onSelectIncident).toHaveBeenCalledWith("inc1");
  });
});

test("Record expense, via the Vehicle actions menu, opens the sheet pre-filled to this vehicle (Web-P8b)", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({
    id: "e1",
    vehicleId: "v1",
    tripId: null,
    incidentId: null,
    category: "fuel",
    amountMinor: "5",
    spentOn: "2026-08-04",
    borneBy: "driver",
    borneByDriverId: "d1",
    borneByCustomerId: null,
    paidByUserId: "u1",
    litres: null,
    note: null,
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Record expense" }));

  // Pre-filled and locked to this vehicle — no vehicle picker rendered.
  expect(screen.queryByText("Choose vehicle")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Choose category" }));
  await user.click(screen.getByRole("button", { name: "Fuel" }));
  await user.click(screen.getByRole("button", { name: "Record expense" }));

  await vi.waitFor(() => {
    expect(post).toHaveBeenCalledWith(
      "/api/expense",
      expect.objectContaining({ vehicleId: "v1", category: "fuel" }),
    );
  });
});

test("no active arrangement renders NotAvailable, never a blank or a zero", async () => {
  const get = baseGet({
    "/api/vehicle/v1": { ...baseVehicle, arrangement: undefined },
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("no active arrangement")).toBeInTheDocument();
});

test("nothing recorded in any scoped read renders no Paperwork, Costs, Incidents or History section", async () => {
  const get = baseGet();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Bus")).toBeInTheDocument();
  expect(screen.queryByText(/Paperwork/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Costs/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Incidents/)).not.toBeInTheDocument();
  expect(screen.queryByText(/History/)).not.toBeInTheDocument();
});

test("paperwork lists every document type with a date set", async () => {
  const documents: VehicleDocumentResponse[] = [
    { docType: "insurance", expiryDate: "2026-09-30" },
    { docType: "revenue_licence", expiryDate: "2027-01-15" },
  ];
  const get = baseGet({ "/api/vehicle/v1/document": documents });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Paperwork · 2")).toBeInTheDocument();
  expect(screen.getByText("Insurance")).toBeInTheDocument();
  expect(screen.getByText("Revenue licence")).toBeInTheDocument();
  expect(screen.getByText("Expires 30 Sept 2026")).toBeInTheDocument();
});

test("GAP-102: Renew paperwork from the vehicle actions menu upserts the selected document", async () => {
  const user = userEvent.setup();
  const put = vi.fn().mockResolvedValue({
    docType: "permit",
    expiryDate: "2027-01-15",
    reference: "permit-42",
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get: baseGet(), put },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Renew paperwork" }));
  await user.click(await screen.findByRole("button", { name: "Permit" }));
  fireEvent.change(screen.getByLabelText(/Permit expiry/), {
    target: { value: "2027-01-15" },
  });
  await user.type(screen.getByLabelText("Reference (optional)"), "permit-42");
  await user.click(screen.getByRole("button", { name: "Save paperwork" }));

  await vi.waitFor(() =>
    expect(put).toHaveBeenCalledWith("/api/vehicle/v1/document", {
      docType: "permit",
      expiryDate: "2027-01-15",
      reference: "permit-42",
    }),
  );
});

test("GAP-102: tapping an existing paperwork row opens it prefilled for renewal", async () => {
  const user = userEvent.setup();
  const documents: VehicleDocumentResponse[] = [
    { docType: "revenue_licence", expiryDate: "2027-01-15", reference: "RL-1" },
  ];
  const put = vi.fn().mockResolvedValue({
    docType: "revenue_licence",
    expiryDate: "2027-02-20",
    reference: "RL-1",
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get: baseGet({ "/api/vehicle/v1/document": documents }), put },
  );

  await user.click(await screen.findByRole("button", { name: /Revenue licence/ }));
  const expiryInput = screen.getByLabelText(/Revenue licence expiry/);
  expect(expiryInput).toHaveValue("2027-01-15");
  expect(screen.getByLabelText("Reference (optional)")).toHaveValue("RL-1");

  fireEvent.change(expiryInput, { target: { value: "2027-02-20" } });
  await user.click(screen.getByRole("button", { name: "Save paperwork" }));

  await vi.waitFor(() =>
    expect(put).toHaveBeenCalledWith("/api/vehicle/v1/document", {
      docType: "revenue_licence",
      expiryDate: "2027-02-20",
      reference: "RL-1",
    }),
  );
});

test("a voided expense is hidden by default behind a labelled toggle, then shows struck through with its reason (W-50/GAP-222)", async () => {
  const expenses: ExpenseListRow[] = [
    {
      id: "e1",
      vehicleId: "v1",
      tripId: null,
      incidentId: null,
      category: "fuel",
      amountMinor: "500000",
      spentOn: "2026-07-20",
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
    },
    {
      id: "e2",
      vehicleId: "v1",
      tripId: null,
      incidentId: null,
      category: "repairs",
      amountMinor: "1200000",
      spentOn: "2026-07-10",
      borneBy: "us",
      borneByDriverId: null,
      borneByCustomerId: null,
      paidByUserId: null,
      litres: null,
      note: null,
      voidedAt: "2026-07-11T00:00:00Z",
      voidedReason: "wrong vehicle",
      odometerReadingId: null,
      odometerReadingKm: null,
      odometerReadingSource: null,
      replacesId: null,
    },
  ];
  const get = baseGet({ "/api/vehicle/v1/expense": expenses });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  // GAP-221: the heading's count and total now describe the same rows —
  // one live expense, Rs 5,000 — rather than a count of two beside a total
  // that only ever summed one of them.
  expect(await screen.findByText("Costs · 1")).toBeInTheDocument();
  expect(screen.getByText("Fuel")).toBeInTheDocument();
  // GAP-222: the voided row is hidden by default, named only by the toggle.
  expect(screen.queryByText("Repairs")).not.toBeInTheDocument();
  expect(screen.queryByText("Voided")).not.toBeInTheDocument();
  const showVoided = screen.getByRole("button", { name: "1 voided · Show" });

  await userEvent.setup().click(showVoided);

  const voidedCategory = await screen.findByText("Repairs");
  expect(voidedCategory).toHaveClass("line-through");
  expect(screen.getByText("Voided")).toBeInTheDocument();
  expect(screen.getByText("wrong vehicle")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "1 voided · Hide" })).toBeInTheDocument();
  // The heading total is unaffected by expanding — still the one live row.
  expect(screen.getAllByText("Rs 5,000")).toHaveLength(2);
});

test("history merges lease and daily-lease periods into one chronological list", async () => {
  const leases: VehicleLeaseHistoryRow[] = [
    {
      id: "l1",
      status: "closed",
      startDate: "2025-01-01",
      endDate: "2025-12-31",
      rentAmountMinor: "4500000",
      customerId: "c1",
      customerName: "Acme Traders",
    },
  ];
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({
    "/api/vehicle/v1/lease": leases,
    "/api/vehicle/v1/daily-lease": dailyLeases,
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("History · 2")).toBeInTheDocument();
  expect(screen.getByText("Daily lease · Rs 4,500/day")).toBeInTheDocument();
  expect(screen.getByText("Lease out · Rs 45,000/month")).toBeInTheDocument();
  expect(screen.getByText("Sunil Perera · 1 Jun 2026 – ongoing")).toBeInTheDocument();
  expect(screen.getByText("Acme Traders · 1 Jan 2025 – 31 Dec 2025")).toBeInTheDocument();
});

test("a lease entry in History is tappable onto its own hub; a daily-lease entry is not (Web-P6b)", async () => {
  const user = userEvent.setup();
  const leases: VehicleLeaseHistoryRow[] = [
    {
      id: "l1",
      status: "closed",
      startDate: "2025-01-01",
      endDate: "2025-12-31",
      rentAmountMinor: "4500000",
      customerId: "c1",
      customerName: "Acme Traders",
    },
  ];
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({
    "/api/vehicle/v1/lease": leases,
    "/api/vehicle/v1/daily-lease": dailyLeases,
  });
  const onSelectLease = vi.fn();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={onSelectLease}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  await user.click(await screen.findByText("Lease out · Rs 45,000/month"));
  expect(onSelectLease).toHaveBeenCalledOnce();
  expect(onSelectLease).toHaveBeenCalledWith("l1");

  // The daily-lease row has nothing to go to yet — a plain row, not a button.
  const dailyLeaseText = screen.getByText("Daily lease · Rs 4,500/day");
  expect(dailyLeaseText.closest("button")).toBeNull();
});

test("F-4.8/GAP-25: End daily lease is offered only when one is actually running, and ends the right one", async () => {
  const user = userEvent.setup();
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({ "/api/vehicle/v1/daily-lease": dailyLeases });
  const post = vi.fn().mockResolvedValue({
    id: "dl1",
    vehicleId: "v1",
    driverId: "d1",
    patternType: "every_day",
    patternWeekdays: null,
    effectiveFrom: "2026-06-01",
    effectiveTo: "2026-08-15",
    dailyLeaseAmountMinor: "450000",
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "End daily lease" }));
  await user.click(await screen.findByRole("button", { name: "End daily lease" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  const [url, body] = post.mock.calls[0] as [string, { effectiveTo: string }];
  expect(url).toBe("/api/daily-lease/dl1/end");
  expect(body.effectiveTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("F-4.3/GAP-2: Change the daily lease amount is offered only when one is actually running, and changes the right one", async () => {
  const user = userEvent.setup();
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({ "/api/vehicle/v1/daily-lease": dailyLeases });
  const post = vi.fn().mockResolvedValue({
    dailyLeaseId: "dl1",
    dailyLeaseAmountMinor: "600000",
    effectiveFrom: "2026-08-15",
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Change the daily lease amount" }));
  await user.click(screen.getByRole("button", { name: "Enter new daily lease amount" }));
  await user.click(screen.getByRole("button", { name: "6" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Change the daily lease amount" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/daily-lease/dl1/rate",
      expect.objectContaining({ dailyLeaseAmountMinor: "6" }),
    ),
  );
});

test("F-4.7/GAP-146: Change daily lease driver is offered only when one is actually running, and changes the right one", async () => {
  const user = userEvent.setup();
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({
    "/api/vehicle/v1/daily-lease": dailyLeases,
    "/api/driver": [
      {
        id: "d1",
        name: "Sunil Perera",
        mobile: null,
        driverDayFeeMinor: null,
        driverTripFeeMinor: null,
        licenceExpiry: null,
      },
      {
        id: "d2",
        name: "Nimal Fernando",
        mobile: null,
        driverDayFeeMinor: null,
        driverTripFeeMinor: null,
        licenceExpiry: null,
      },
    ],
  });
  const post = vi.fn().mockResolvedValue({
    id: "dl2",
    vehicleId: "v1",
    driverId: "d2",
    patternType: "every_day",
    patternWeekdays: null,
    effectiveFrom: businessToday(),
    effectiveTo: null,
    dailyLeaseAmountMinor: "450000",
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Change daily lease driver" }));
  await user.click(await screen.findByRole("button", { name: "Choose driver" }));
  await user.click(await screen.findByRole("button", { name: "Nimal Fernando" }));
  await user.click(screen.getByRole("button", { name: "Change driver" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/daily-lease/dl1/change-driver",
      expect.objectContaining({ driverId: "d2" }),
    ),
  );
});

test("F-1.7/GAP-146: Skip daily lease day is offered only when one is actually running, and skips the right lease", async () => {
  const user = userEvent.setup();
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({ "/api/vehicle/v1/daily-lease": dailyLeases });
  const post = vi.fn().mockResolvedValue({
    id: "11111111-1111-1111-1111-111111111111",
    dailyLeaseId: "dl1",
    exceptionDate: businessToday(),
    reason: null,
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Skip daily lease day" }));
  await user.click(screen.getByRole("button", { name: "Skip daily lease day" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/daily-lease/dl1/exception",
      expect.objectContaining({ exceptionDate: businessToday() }),
    ),
  );
});

test("GAP-147: a skipped daily lease day can be undone from the vehicle overview", async () => {
  const user = userEvent.setup();
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ];
  const get = baseGet({
    "/api/vehicle/v1/daily-lease": dailyLeases,
    "/api/daily-lease/dl1/exception": [
      {
        id: "11111111-1111-4111-8111-111111111111",
        dailyLeaseId: "dl1",
        exceptionDate: "2026-08-21",
        reason: "Driver wedding",
      },
    ],
  });
  const post = vi.fn().mockResolvedValue({
    id: "11111111-1111-4111-8111-111111111111",
    voidedAt: "2026-08-20T00:00:00.000Z",
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get, post },
  );

  expect(await screen.findByText("Skipped daily-lease days · 1")).toBeInTheDocument();
  expect(screen.getByText("21 Aug 2026")).toBeInTheDocument();
  expect(screen.getByText("Driver wedding")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Undo skip" }));
  await user.type(screen.getByLabelText("Reason"), "Driver came back");
  const undoButtons = screen.getAllByRole("button", { name: "Undo skip" });
  const sheetUndoButton = undoButtons[undoButtons.length - 1];
  if (sheetUndoButton === undefined) throw new Error("Undo skip button not found");
  await user.click(sheetUndoButton);

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/daily-lease/dl1/exception/11111111-1111-4111-8111-111111111111/void",
      { reason: "Driver came back" },
    ),
  );
});

test("F-4.8/GAP-25: no End daily lease action when nothing is currently running", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  expect(screen.queryByRole("button", { name: "End daily lease" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Change daily lease driver" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Skip daily lease day" })).toBeNull();
});

test("Incidents lists every one with its own status, and each row is tappable (Web-P8a)", async () => {
  const user = userEvent.setup();
  const incidents: IncidentResponse[] = [
    {
      id: "inc1",
      vehicleId: "v1",
      leaseId: null,
      status: "closed",
      occurredOn: "2026-06-01",
      description: "Rear bumper damage",
      offRoadFrom: "2026-06-01",
      offRoadTo: "2026-06-03",
      rentTreatment: "continue",
      closedAt: "2026-06-10",
    },
    {
      id: "inc2",
      vehicleId: "v1",
      leaseId: null,
      status: "open",
      occurredOn: "2026-07-08",
      description: null,
      offRoadFrom: null,
      offRoadTo: null,
      rentTreatment: null,
      closedAt: null,
    },
  ];
  const get = baseGet({ "/api/vehicle/v1/incident": incidents });
  const onSelectIncident = vi.fn();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={onSelectIncident}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
  );

  expect(await screen.findByText("Incidents · 2")).toBeInTheDocument();
  expect(screen.getByText("Rear bumper damage")).toBeInTheDocument();
  expect(screen.getByText("Incident with no description")).toBeInTheDocument();
  expect(screen.getByText("Closed")).toBeInTheDocument();
  expect(screen.getByText("Open")).toBeInTheDocument();
  // UI-LF-04: status is a Badge with its own token, not plain muted text —
  // open and closed must not read identically.
  expect(screen.getByText("Closed").className).toContain("bg-good/15");
  expect(screen.getByText("Open").className).toContain("bg-warning/15");

  await user.click(screen.getByText("Rear bumper damage"));
  expect(onSelectIncident).toHaveBeenCalledWith("inc1");
});

/**
 * F-1.7's entry point (B10, GAP-51). Until this shipped there was no screen
 * anywhere that could start a daily lease, so arrangement B — the model the
 * bus in this project's own running example runs on — could not be started
 * by anyone. The gating is asserted both ways because "offered everywhere"
 * and "offered nowhere" are both wrong and only one of them is obvious.
 */
test.each([
  ["B", true],
  [undefined, true],
  ["A", false],
  ["C", false],
] as const)(
  "Start a daily lease is offered for arrangement %s: %s",
  async (arrangement, expected) => {
    const user = userEvent.setup();
    // `arrangement` is destructured off rather than overwritten: spreading
    // `{...baseVehicle}` and omitting the key leaves `baseVehicle`'s own "B"
    // in place, so the undefined case would silently re-test B.
    const { arrangement: _ignored, ...withoutArrangement } = baseVehicle;
    const get = baseGet({
      "/api/vehicle/v1":
        arrangement === undefined ? withoutArrangement : { ...baseVehicle, arrangement },
    });
    renderWithProviders(
      <VehicleOverviewScreen
        vehicleId="v1"
        onBack={() => {}}
        onViewCalendar={() => {}}
        onSelectLease={() => {}}
        onSelectIncident={() => {}}
        onStartDailyLease={() => undefined}
        onBookTrip={() => undefined}
      />,
      { get },
    );

    await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));

    const action = screen.queryByRole("button", { name: "Start a daily lease" });
    if (expected) expect(action).toBeInTheDocument();
    else expect(action).not.toBeInTheDocument();
  },
);

test("Start a daily lease, via the Vehicle actions menu, calls onStartDailyLease", async () => {
  const user = userEvent.setup();
  const onStartDailyLease = vi.fn();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={onStartDailyLease}
      onBookTrip={() => undefined}
    />,
    { get: baseGet() },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Start a daily lease" }));

  expect(onStartDailyLease).toHaveBeenCalledOnce();
});

test("GAP-97: Book trip, via the Vehicle actions menu, calls onBookTrip", async () => {
  const user = userEvent.setup();
  const onBookTrip = vi.fn();
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={onBookTrip}
    />,
    { get: baseGet() },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Book trip" }));

  expect(onBookTrip).toHaveBeenCalledOnce();
});

test("GAP-158: Book trip is present for arrangement A too — occupancy on the requested dates decides, not the vehicle's standing arrangement", async () => {
  const user = userEvent.setup();
  const onBookTrip = vi.fn();
  const get = baseGet({ "/api/vehicle/v1": { ...baseVehicle, arrangement: "A" } });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={onBookTrip}
    />,
    { get },
  );

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Book trip" }));

  expect(onBookTrip).toHaveBeenCalledOnce();
});

function renderOverviewAs(role: "owner" | "manager" | "driver", get = baseGet()) {
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get },
    undefined,
    { userId: "u1", businessId: "b1", role },
  );
  return get;
}

/** GAP-238/F-12.1: `manageVehicleLoans` — owners only, matching the Worker's own gate. */
test("GAP-238: an owner gets Record a vehicle loan in the actions menu, and it opens the sheet", async () => {
  const user = userEvent.setup();
  renderOverviewAs("owner");

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  await user.click(await screen.findByRole("button", { name: "Record a vehicle loan" }));

  expect(await screen.findByRole("dialog", { name: "Record a vehicle loan" })).toBeInTheDocument();
});

test("GAP-238: a manager has no Record a vehicle loan action — absent, not disabled (M-22)", async () => {
  const user = userEvent.setup();
  renderOverviewAs("manager");

  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  expect(await screen.findByRole("button", { name: "Record expense" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record a vehicle loan" })).not.toBeInTheDocument();
});

test("GAP-238/W-70: a manager sees the vehicle's loan section (viewReports)", async () => {
  const get = baseGet({
    "/api/vehicle/v1/loan": [
      {
        id: "11111111-1111-4111-8111-111111111111",
        vehicleId: "v1",
        lender: "People's Leasing",
        liabilityOwnerUserId: null,
        principalMinor: "100000000",
        totalRepayableMinor: "124000000",
        termMonths: 24,
        monthlyPaymentMinor: null,
        paymentDay: null,
        amortisationMethod: "flat",
        downPaymentMinor: null,
        downPaymentByUserId: null,
        startedOn: "2026-03-01",
        closedOn: null,
        remainingToPayMinor: "99000000",
        behindByMinor: null,
      },
    ],
  });
  renderOverviewAs("manager", get);

  expect(await screen.findByText("Loan · 1")).toBeInTheDocument();
});

test("GAP-238/W-49: a role without viewReports never reads the loan at all", async () => {
  const get = renderOverviewAs("driver");

  expect(await screen.findByText("Bus")).toBeInTheDocument();
  expect(get).not.toHaveBeenCalledWith("/api/vehicle/v1/loan");
});

const manager = { userId: "u1", businessId: "b1", role: "manager" as const };

function renderOverview(
  api: Parameters<typeof renderWithProviders>[1],
  me: Parameters<typeof renderWithProviders>[3] = manager,
) {
  return renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    api,
    undefined,
    me,
  );
}

/** GAP-239/F-1.12: a mistyped registration is correctable from the vehicle's own actions menu. */
test("GAP-239: Edit details, via the Vehicle actions menu, PATCHes only the corrected registration", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue({ ...baseVehicle, registration: "CAB-1243" });
  renderOverview({ get: baseGet(), patch });

  await editOneField(user, "Vehicle actions", {
    label: "Registration",
    from: "CAB-1234",
    to: "CAB-1243",
    save: "Save vehicle details",
  });

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/vehicle/v1", { registration: "CAB-1243" }),
  );
});

test("GAP-239: Edit details is absent for an archived vehicle and without a manageEntities role", async () => {
  const user = userEvent.setup();
  const { unmount } = renderOverview({
    get: baseGet({ "/api/vehicle/v1": { ...baseVehicle, lifecycle: "archived" } }),
  });
  await expectActionsAbsent(user, "Vehicle actions", "Unarchive vehicle", ["Edit details"]);
  unmount();

  renderOverview({ get: baseGet() }, linkedDriverMe);
  await expectActionsAbsent(user, "Vehicle actions", "Archive vehicle", [
    "Edit details",
    "Change history",
  ]);
});

test("GAP-239: Change history, via Vehicle actions, shows the registration change in plain words", async () => {
  const user = userEvent.setup();
  const get = withHistory(
    baseGet(),
    "/api/audit-log/vehicle/v1",
    { registration: "CAB-1234" },
    { registration: "CAB-1243" },
  );
  renderOverview({ get });

  await chooseAction(user, "Vehicle actions", "Change history");
  expect(
    await screen.findByText("Registration changed from “CAB-1234” to “CAB-1243”"),
  ).toBeInTheDocument();
});

test("GAP-264: an archived vehicle offers no new work, but still takes a late cost or incident", async () => {
  const user = userEvent.setup();
  renderOverview({
    get: baseGet({
      "/api/vehicle/v1": { ...baseVehicle, lifecycle: "archived" },
      "/api/vehicle/v1/daily-lease": [
        {
          id: "dl1",
          driverId: "d1",
          driverName: "Sunil",
          patternType: "every_day",
          patternWeekdays: null,
          effectiveFrom: "2026-07-01",
          effectiveTo: null,
          dailyLeaseAmountMinor: "500000",
          amounts: [
            { dailyLeaseAmountMinor: "500000", effectiveFrom: "2026-07-01", effectiveTo: null },
          ],
        },
      ],
    }),
  });
  await screen.findByText(/^Sunil/);
  await expectActionsAbsent(user, "Vehicle actions", "Unarchive vehicle", [
    "Start a daily lease",
    "Book trip",
    "Change daily lease driver",
  ]);
  for (const name of ["Record expense", "Report incident", "End daily lease"]) {
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  }
});

test("GAP-264: a refused archive says why in the server's own words", async () => {
  const user = userEvent.setup();
  const why = "This vehicle has a rental that is not closed yet — close the rental first";
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "VEHICLE_HAS_RUNNING_LEASE", why, "req-1"));
  renderOverview({ get: baseGet(), post });

  await chooseAction(user, "Vehicle actions", "Archive vehicle");
  await user.click(await screen.findByRole("button", { name: "Archive vehicle" }));
  expect(await screen.findByText(why)).toBeInTheDocument();
});

const fixedDailyLease: VehicleDailyLeaseHistoryRow = {
  id: "dl-fixed",
  effectiveFrom: "2026-06-01",
  effectiveTo: "2099-12-31",
  dailyLeaseAmountMinor: "450000",
  amounts: [{ dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null }],
  driverId: "d1",
  driverName: "Sunil Perera",
};

test("GAP-264: a daily lease agreed with a last day still to come can be ended", async () => {
  const user = userEvent.setup();
  const row = fixedDailyLease;
  const over = { ...row, id: "dl-over", effectiveFrom: "2020-01-01", effectiveTo: "2020-12-31" };
  const post = vi.fn().mockResolvedValue({});
  renderOverview({ get: baseGet({ "/api/vehicle/v1/daily-lease": [over, row] }), post });

  await screen.findAllByText(/^Sunil Perera/);
  await chooseAction(user, "Vehicle actions", "End daily lease");
  await user.click(await screen.findByRole("button", { name: "End daily lease" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(post.mock.calls[0]?.[0]).toBe("/api/daily-lease/dl-fixed/end");
});

test("GAP-264: with the next daily lease already agreed, End is for the one running today", async () => {
  const user = userEvent.setup();
  const next = {
    ...fixedDailyLease,
    id: "dl-next",
    effectiveFrom: "2100-01-01",
    effectiveTo: null,
  };
  const post = vi.fn().mockResolvedValue({});
  renderOverview({
    get: baseGet({ "/api/vehicle/v1/daily-lease": [next, fixedDailyLease] }),
    post,
  });

  await chooseAction(user, "Vehicle actions", "End daily lease");
  await user.click(await screen.findByRole("button", { name: "End daily lease" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(post.mock.calls[0]?.[0]).toBe("/api/daily-lease/dl-fixed/end");
});

const DAILY_LEASE_CHANGES = [
  "Change daily lease driver",
  "Change the daily lease amount",
  "Skip daily lease day",
];

test.each([
  ["a last day still to come", "2099-12-31"],
  ["today as its last day", businessToday()],
])("GAP-293: a daily lease with %s can be changed and skipped", async (_, effectiveTo) => {
  const user = userEvent.setup();
  const next = {
    ...fixedDailyLease,
    id: "dl-next",
    effectiveFrom: "2100-01-01",
    effectiveTo: null,
  };
  const row = { ...fixedDailyLease, effectiveTo };
  const post = vi.fn().mockResolvedValue({});
  renderOverview({ get: baseGet({ "/api/vehicle/v1/daily-lease": [next, row] }), post });

  await screen.findAllByText(/^Sunil Perera/);
  await user.click(await screen.findByRole("button", { name: "Vehicle actions" }));
  for (const name of DAILY_LEASE_CHANGES) {
    expect(await screen.findByRole("button", { name })).toBeInTheDocument();
  }
  await user.click(screen.getByRole("button", { name: "Skip daily lease day" }));
  // GAP-323: with two, the person says which.
  await user.click(await screen.findByRole("button", { name: "Choose daily lease" }));
  await user.click(await screen.findByRole("button", { name: /Running since/ }));
  await user.click(await screen.findByRole("button", { name: "Skip daily lease day" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  // The one chosen, which is running today, not the next one.
  expect(post.mock.calls[0]?.[0]).toBe("/api/daily-lease/dl-fixed/exception");
});

test("GAP-293: a daily lease whose last day has passed offers none of them", async () => {
  const user = userEvent.setup();
  const over = { ...fixedDailyLease, effectiveTo: addDays(businessToday(), -1) };
  renderOverview({ get: baseGet({ "/api/vehicle/v1/daily-lease": [over] }) });

  await screen.findAllByText(/^Sunil Perera/);
  await expectActionsAbsent(user, "Vehicle actions", "Record expense", [
    ...DAILY_LEASE_CHANGES,
    "End daily lease",
  ]);
});

describe("GAP-315: history gives the amount in force, and one agreed ahead with its date", () => {
  const today = businessToday();
  const ahead = addDays(today, 40);
  const agreed = (
    dailyLeaseAmountMinor: string,
    effectiveFrom: string,
    effectiveTo: string | null = null,
  ) => ({ dailyLeaseAmountMinor, effectiveFrom, effectiveTo });
  const shortDate = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  test.each([
    [
      "one agreed from later on",
      { amounts: [agreed("450000", "2026-06-01", addDays(ahead, -1)), agreed("600000", ahead)] },
      `Daily lease · Rs 4,500/day, then Rs 6,000/day from ${shortDate.format(new Date(`${ahead}T00:00:00Z`))}`,
    ],
    [
      "one that has already begun",
      { amounts: [agreed("400000", "2026-06-01", addDays(today, -1)), agreed("450000", today)] },
      "Daily lease · Rs 4,500/day",
    ],
    [
      "a daily lease that has not begun",
      { effectiveFrom: ahead, amounts: [agreed("450000", ahead)] },
      "Daily lease · Rs 4,500/day",
    ],
    [
      "one that has ended: its last day's, whatever the row itself says",
      {
        effectiveTo: "2026-06-20",
        dailyLeaseAmountMinor: "999900",
        amounts: [agreed("400000", "2026-06-01", "2026-06-09"), agreed("450000", "2026-06-10")],
      },
      "Daily lease · Rs 4,500/day",
    ],
    [
      "one that has ended, at an amount whose own last day also went by",
      {
        effectiveTo: "2026-06-20",
        dailyLeaseAmountMinor: "999900",
        amounts: [agreed("450000", "2026-06-01", "2026-06-25")],
      },
      "Daily lease · Rs 4,500/day",
    ],
    [
      "no amount given for today: the row's own",
      { amounts: [agreed("400000", "2026-06-01", "2026-06-09")] },
      "Daily lease · Rs 4,500/day",
    ],
  ])("%s", async (_, over, text) => {
    const row = { ...fixedDailyLease, ...over };
    renderOverview({ get: baseGet({ "/api/vehicle/v1/daily-lease": [row] }) });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  // A release puts the web out before the Worker, whose answer has no `amounts` yet.
  test("an answer from before the list was sent shows its one amount", async () => {
    const { amounts: _notSent, ...row } = fixedDailyLease;
    renderOverview({ get: baseGet({ "/api/vehicle/v1/daily-lease": [row] }) });
    expect(await screen.findByText("Daily lease · Rs 4,500/day")).toBeInTheDocument();
  });
});
