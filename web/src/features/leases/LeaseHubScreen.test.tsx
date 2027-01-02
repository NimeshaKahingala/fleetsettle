import type {
  BillingPeriodResponse,
  CustomerResponse,
  LeaseObligationRow,
  LeaseResponse,
} from "@fleetsettle/shared/schemas";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { byKey } from "../../test/byKey.js";
import { ApiError } from "../../lib/api.js";
import { duesServer, expectOneRequest } from "../../test/duesServer.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { LeaseHubScreen } from "./LeaseHubScreen.js";

const owner = { userId: "u1", businessId: "b1", role: "owner" as const };
const manager = { userId: "u1", businessId: "b1", role: "manager" as const };

const lease: LeaseResponse = {
  id: "l1",
  vehicleId: "v1",
  customerId: "c1",
  status: "active",
  startDate: "2026-01-12",
  endDate: null,
  billingDay: 12,
  rentAmountMinor: "7000000",
  mileageDailyLimitKm: 100,
  mileageExcessRateMinor: "5000",
  reminderDaysBefore: 3,
};

const customer: CustomerResponse = {
  id: "c1",
  customerType: "person",
  name: "Acme Traders",
  nic: null,
  registrationNo: null,
  contactPerson: null,
  mobile: null,
  address: null,
};

const billingPeriods: BillingPeriodResponse[] = [
  {
    id: "bp1",
    leaseId: "l1",
    seq: 1,
    periodStart: "2026-01-12",
    periodEnd: "2026-02-11",
    daysCount: 31,
    rentAmountMinor: "7000000",
    allowanceKm: 3100,
  },
];

const rentDue: LeaseObligationRow = {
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

const paidExcess: LeaseObligationRow = {
  id: "o2",
  kind: "mileage_excess",
  dueOn: "2026-02-11",
  effectiveDueOn: "2026-02-11",
  amountMinor: "50000",
  settledMinor: "50000",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "paid",
};

const dues: LeaseObligationRow[] = [rentDue, paidExcess];

/** Every scoped read this screen fetches defaults to empty/undefined-safe, the same `baseGet` convention `VehicleOverviewScreen.test.tsx` already established. */
function baseGet(overrides: Record<string, unknown> = {}) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path]);
    if (path === "/api/lease/l1") return Promise.resolve(lease);
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    // Collect payment reads the customer's open dues itself (GAP-263).
    if (path === "/api/customer/c1/obligation") {
      const rows = (overrides["/api/lease/l1/obligation"] ?? []) as LeaseObligationRow[];
      return Promise.resolve(
        rows.filter((r) => r.status === "pending" || r.status === "part_paid"),
      );
    }
    return Promise.resolve([]);
  });
  return get;
}

test("renders terms, billing periods and dues once loaded", async () => {
  const get = baseGet({
    "/api/lease/l1/billing-period": billingPeriods,
    "/api/lease/l1/obligation": dues,
  });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  expect(await screen.findByRole("heading", { name: "Acme Traders" })).toBeInTheDocument();
  expect(screen.getByText("Active")).toBeInTheDocument();
  // The monthly-amount StatTile, the billing period card and the "Rent"
  // due all happen to read 70,000 in this fixture — real occurrences, not
  // duplicates of the same fact.
  expect(screen.getAllByText("Rs 70,000").length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText(/km\/day/)).toHaveTextContent("100 km/day · Rs 50/km excess");

  expect(screen.getByText("Billing periods · 1")).toBeInTheDocument();
  expect(screen.getByText("Dues · 2")).toBeInTheDocument();
  expect(screen.getByText("Rent")).toBeInTheDocument();
  expect(screen.getByText("Mileage excess")).toBeInTheDocument();
  expect(screen.getByText(/Paid/)).toBeInTheDocument();
});

test("GAP-101: a failed lease read shows a failure notice, never an eternal spinner", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  expect(await screen.findByText("Something went wrong loading this lease.")).toBeInTheDocument();
});

test("GAP-101: a failed dues read shows a failure notice, never a silently empty 'Dues' section that hides money owed", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/obligation") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/lease/l1") return Promise.resolve(lease);
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    return Promise.resolve([]);
  });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  expect(await screen.findByText("Something went wrong loading dues.")).toBeInTheDocument();
  expect(screen.queryByText(/Dues ·/)).not.toBeInTheDocument();
});

test("a pending due opens an action sheet offering collect payment and adjust or waive", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByText("Rent"));

  expect(await screen.findByRole("button", { name: "Collect payment" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Adjust or waive" })).toBeInTheDocument();
});

test("a due already paid is a plain row, not tappable", async () => {
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  const paidRow = await screen.findByText("Mileage excess");
  expect(paidRow.closest("button")).toBeNull();
});

test("collect payment from an action sheet opens the amount step, pre-filled from that due", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByText("Rent"));
  await user.click(screen.getByRole("button", { name: "Collect payment" }));

  expect(await screen.findByText("Amount received")).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 70,000"),
  );
});

test("GAP-144: collecting payment here invalidates Home's own receivables read, not just this lease's own obligation list", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  const post = vi.fn().mockResolvedValue({
    id: "p1",
    amountMinor: "7000000",
    occurredOn: "2026-08-01",
    allocations: [],
    unallocatedMinor: "0",
  });
  const { queryClient } = renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
    { get, post },
  );
  queryClient.setQueryData(["reports", "receivables"], [{ partyId: "c1" }]);

  await user.click(await screen.findByText("Rent"));
  await user.click(screen.getByRole("button", { name: "Collect payment" }));
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 70,000"),
  );
  await user.click(screen.getByRole("button", { name: "Save" }));
  await byKey(user).click(await screen.findByRole("button", { name: "Confirm" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalled());
  expect(queryClient.getQueryState(["reports", "receivables"])?.isInvalidated).toBe(true);
});

test("adjust or waive from an action sheet opens the adjust sheet for that due", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByText("Rent"));
  await user.click(screen.getByRole("button", { name: "Adjust or waive" }));

  expect(await screen.findByText("Type")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Waive" })).toBeInTheDocument();
});

test("F-8.3/GAP-148: an owner can write off a selected due from the lease hub", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  const post = vi.fn().mockResolvedValue({
    id: "wo1",
    obligationId: "o1",
    partyType: "customer",
    partyCustomerId: "c1",
    partyDriverId: null,
    vehicleId: "v1",
    amountMinor: "7000000",
    reason: "Customer disappeared",
    writtenOffOn: "2026-08-20",
    replacesId: null,
  });
  renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
    { get, post },
    undefined,
    owner,
  );

  await user.click(await screen.findByText("Rent"));
  await user.click(screen.getByRole("button", { name: "Write off" }));
  await user.type(screen.getByLabelText("Reason"), "Customer disappeared");
  await user.click(screen.getByRole("button", { name: "Write off" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/write-off",
      expect.objectContaining({
        obligationId: "o1",
        partyType: "customer",
        partyCustomerId: "c1",
        vehicleId: "v1",
        amountMinor: "7000000",
        reason: "Customer disappeared",
      }),
    ),
  );
});

test("F-8.3/M-22: a manager does not see the owner-only write-off action", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
    { get },
    undefined,
    manager,
  );

  await user.click(await screen.findByText("Rent"));

  expect(screen.queryByRole("button", { name: "Write off" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Adjust or waive" })).toBeInTheDocument();
});

test("the sticky Collect payment action opens the amount step with nothing pre-filled", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByRole("button", { name: "Collect payment" }));

  expect(await screen.findByText("Amount received")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 0");
});

test("the lease-actions app-bar action lists Renew, Read odometer and Close the lease", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": [] });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByRole("button", { name: "Lease actions" }));

  expect(screen.getByRole("button", { name: "Renew" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Read odometer" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Close the lease" })).toBeInTheDocument();
});

test("Renew, from the lease-actions sheet, opens the renew sheet pre-filled with the current rent", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": [] });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByRole("button", { name: "Lease actions" }));
  await user.click(screen.getByRole("button", { name: "Renew" }));

  expect(await screen.findByText("New monthly amount")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Rs 70,000" })).toBeInTheDocument();
});

test("Read odometer, from the lease-actions sheet, opens the reading form", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": [] });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByRole("button", { name: "Lease actions" }));
  await user.click(screen.getByRole("button", { name: "Read odometer" }));

  expect(await screen.findByText("Source")).toBeInTheDocument();
  expect(screen.getByLabelText("Reading (km)")).toBeInTheDocument();
});

test("Close the lease, from the lease-actions sheet, calls onCloseLease", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": [] });
  const onCloseLease = vi.fn();
  renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={onCloseLease} />,
    { get },
  );

  await user.click(await screen.findByRole("button", { name: "Lease actions" }));
  await user.click(screen.getByRole("button", { name: "Close the lease" }));

  expect(onCloseLease).toHaveBeenCalledOnce();
});

test("F-8.4/GAP-148: a closed lease can record a late charge from lease actions", async () => {
  const user = userEvent.setup();
  const closedLease: LeaseResponse = { ...lease, status: "closed", endDate: "2026-07-31" };
  const get = baseGet({
    "/api/lease/l1": closedLease,
    "/api/lease/l1/obligation": dues,
  });
  const post = vi.fn().mockResolvedValue({
    obligationId: "o-late",
    partyType: "customer",
    amountMinor: "125000",
    dueOn: "2026-08-20",
    status: "pending",
    replacesId: null,
    deductedFromFeeOffsetId: null,
  });
  renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
    { get, post },
    undefined,
    manager,
  );

  await user.click(await screen.findByRole("button", { name: "Lease actions" }));

  expect(screen.getByRole("button", { name: "Record late charge" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Close the lease" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Record late charge" }));
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  for (const digit of "125000") {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.type(screen.getByLabelText("Note"), "Parking ticket after return");
  await user.click(screen.getByRole("button", { name: "Record charge" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/post-closure-charge",
      expect.objectContaining({
        partyType: "customer",
        partyCustomerId: "c1",
        vehicleId: "v1",
        sourceType: "lease",
        sourceId: "l1",
        amountMinor: "125000",
        note: "Parking ticket after return",
      }),
    ),
  );
});

test("F-8.4: an active lease does not expose the post-closure charge action", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues });
  renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
    { get },
    undefined,
    manager,
  );

  await user.click(await screen.findByRole("button", { name: "Lease actions" }));

  expect(screen.getByRole("button", { name: "Close the lease" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record late charge" })).not.toBeInTheDocument();
});

test("GAP-147: View adjustments opens the adjustments sheet for the right due", async () => {
  const user = userEvent.setup();
  const get = baseGet({ "/api/lease/l1/obligation": dues, "/api/adjustment?obligationId=o1": [] });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByText("Rent"));
  await user.click(screen.getByRole("button", { name: "View adjustments" }));

  expect(await screen.findByText("No adjustments recorded yet.")).toBeInTheDocument();
  expect(get.mock.calls.some((call) => call[0] === "/api/adjustment?obligationId=o1")).toBe(true);
});

describe("GAP-278: a rental that has not started", () => {
  const future: LeaseResponse = { ...lease, startDate: "2099-07-18" };
  const cancelled: LeaseResponse = { ...future, status: "closed", endDate: "2099-07-17" };
  const deposit = { id: "d1", status: "held", heldMinor: "2000000", holdReleaseDate: null };

  function show(rental: LeaseResponse, over: Record<string, unknown> = {}, post = vi.fn()) {
    const answers: Record<string, unknown> = {
      "/api/lease/l1": rental,
      "/api/customer/c1": customer,
      "/api/lease/l1/billing-period": billingPeriods,
      "/api/lease/l1/obligation": dues,
      "/api/lease/l1/deposit": deposit,
      ...over,
    };
    const get = vi.fn().mockImplementation((path: string) => Promise.resolve(answers[path] ?? []));
    renderWithProviders(
      <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
      { get, post },
      undefined,
      manager,
    );
    return { user: userEvent.setup(), get, post };
  }

  test("is cancelled from the screen itself, after saying what happens to the deposit", async () => {
    const post = vi.fn().mockResolvedValue(cancelled);
    const { user, get } = show(future, {}, post);
    await user.click(await screen.findByRole("button", { name: "Cancel this rental" }));
    expect(await screen.findByText(/You still hold the deposit of Rs 20,000/)).toBeVisible();
    expect(post).not.toHaveBeenCalled();

    const reads = get.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Cancel this rental" }));
    expect(post).toHaveBeenCalledWith("/api/lease/l1/cancel", {});
    await vi.waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(reads));
  });

  test("a refusal stays in the sheet, in the server's words", async () => {
    const post = vi
      .fn()
      .mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", "Money has already been", "r"));
    const { user } = show(future, {}, post);
    await user.click(await screen.findByRole("button", { name: "Cancel this rental" }));
    await screen.findByText(/You still hold the deposit/);
    await user.click(screen.getByRole("button", { name: "Cancel this rental" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Money has already been");
  });

  test("is not offered the closing steps, and one that has started is not offered this", async () => {
    const { user } = show(future);
    await user.click(await screen.findByRole("button", { name: "Lease actions" }));
    expect(await screen.findByRole("button", { name: "Renew" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Close the lease" })).not.toBeInTheDocument();
  });

  test("one that has started is closed, not cancelled", async () => {
    show(lease);
    await screen.findByText("Active");
    expect(screen.queryByRole("button", { name: "Cancel this rental" })).not.toBeInTheDocument();
  });

  test("once cancelled says so, and that nothing was paid", async () => {
    show(cancelled, {
      "/api/lease/l1/obligation": [{ ...dues[0], amountMinor: "0", status: "paid" }],
    });
    expect(await screen.findByText("Cancelled")).toBeVisible();
    expect(screen.getByText(/cancelled before it started/)).toBeVisible();
    expect(await screen.findByText(/12 Jan 2026 · Cancelled/)).toBeVisible();
    expect(screen.queryByText(/Paid/)).not.toBeInTheDocument();
    expect(screen.queryByText("Billing periods")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lease actions" })).not.toBeInTheDocument();
  });
});

test("GAP-290: on the lease screen, a due just collected cannot be collected again before the dues reload", async () => {
  const user = userEvent.setup();
  const server = duesServer(baseGet(), ["/api/lease/l1/obligation"]);
  renderWithProviders(
    <LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />,
    server.api,
  );
  const openFromJuly = async () => {
    await user.click(await screen.findByText(/^12 Jul 2026/));
    await user.click(
      within(await screen.findByRole("dialog", { name: "This due" })).getByRole("button", {
        name: "Collect payment",
      }),
    );
  };
  await openFromJuly();
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent(/^Rs 7$/),
  );
  await expectOneRequest(user, server, openFromJuly);
});

test("GAP-263: from a lease, the preview shows the customer's older due on another lease or trip", async () => {
  const user = userEvent.setup();
  const own: LeaseObligationRow = { ...rentDue, dueOn: "2026-02-12" };
  const elsewhere: LeaseObligationRow = {
    ...own,
    id: "t9",
    kind: "trip_fare",
    dueOn: "2026-01-05",
    amountMinor: "2000000",
  };
  const get = baseGet({
    "/api/lease/l1/obligation": [own],
    "/api/customer/c1/obligation": [elsewhere, own],
  });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  await user.click(await screen.findByText("Rent"));
  await user.click(screen.getByRole("button", { name: "Collect payment" }));
  await screen.findByRole("textbox", { name: "Amount received" });
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 70,000"),
  );
  await user.click(screen.getByRole("button", { name: "Save" }));

  const lines = within(await screen.findByRole("dialog"))
    .getAllByRole("listitem")
    .map((el) => el.textContent);
  expect(lines).toEqual(["Trip fare · 5 JanRs 20,000settled", "Rent · 12 FebRs 50,000part paid"]);
});

test("GAP-263: a part-paid due shows what is still owed, out of what it was", async () => {
  const partPaid: LeaseObligationRow = {
    ...rentDue,
    settledMinor: "1000000",
    writtenOffMinor: "4000000",
    status: "part_paid",
  };
  const get = baseGet({ "/api/lease/l1/obligation": [partPaid, paidExcess] });
  renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
    get,
  });

  const row = (await screen.findByText("Rent")).closest("button");
  expect(row).toHaveTextContent("Rs 20,000still owed of Rs 70,000");
  // A finished due keeps its amount: Rs 0 would say nothing about it.
  expect(screen.getByText("Rs 500")).toBeInTheDocument();
});

describe("GAP-310: a rental closed after rent was raised for later months", () => {
  const months: BillingPeriodResponse[] = [
    ...billingPeriods,
    {
      id: "bp2",
      leaseId: "l1",
      seq: 2,
      periodStart: "2026-02-12",
      periodEnd: "2026-03-11",
      daysCount: 28,
      rentAmountMinor: "7000000",
      allowanceKm: 2800,
    },
  ];
  const later: LeaseObligationRow = {
    ...rentDue,
    id: "o3",
    dueOn: "2026-02-12",
    effectiveDueOn: "2026-02-12",
  };
  const show = (rental: LeaseResponse, laterDue: LeaseObligationRow) =>
    renderWithProviders(<LeaseHubScreen leaseId="l1" onBack={() => {}} onCloseLease={() => {}} />, {
      get: baseGet({
        "/api/lease/l1": rental,
        "/api/lease/l1/billing-period": months,
        "/api/lease/l1/obligation": [rentDue, laterDue],
      }),
    });
  const closed: LeaseResponse = { ...lease, status: "closed", endDate: "2026-02-11" };

  test("says the later month was not charged, never that it was paid, and does not list it", async () => {
    show(closed, { ...later, amountMinor: "0", status: "paid" });
    expect(await screen.findByText(/12 Feb 2026 · Not charged/)).toBeVisible();
    expect(screen.queryByText(/Paid/)).not.toBeInTheDocument();
    expect(await screen.findByText("Billing periods · 1")).toBeVisible();
  });

  test("a later month partly let off before the close reads the same, and not as Rs 10,000", async () => {
    show(closed, { ...later, amountMinor: "1000000", waivedMinor: "1000000", status: "waived" });
    expect(await screen.findByText(/12 Feb 2026 · Not charged/)).toBeVisible();
    expect(screen.queryByText("Rs 10,000")).not.toBeInTheDocument();
    expect(screen.queryByText(/Waived/)).not.toBeInTheDocument();
    expect(await screen.findByText("Billing periods · 1")).toBeVisible();
  });

  test("a later month with a loss left on it still shows the loss", async () => {
    show(closed, {
      ...later,
      amountMinor: "3000000",
      writtenOffMinor: "3000000",
      status: "written_off",
    });
    expect(await screen.findByText(/12 Feb 2026 · Written off/)).toBeVisible();
    expect(await screen.findByText("Billing periods · 2")).toBeVisible();
  });

  test("a later month still owed, on one closed before this, keeps showing as owed", async () => {
    show(closed, later);
    expect(await screen.findByText(/12 Feb 2026 · Due/)).toBeVisible();
    expect(await screen.findByText("Billing periods · 2")).toBeVisible();
  });
});
