import type {
  CustomerResponse,
  LeaseObligationRow,
  ListCustomerDepositsResponse,
  ListPaymentsResponse,
  ListWriteOffsResponse,
} from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { byKey } from "../../test/byKey.js";
import { ApiError } from "../../lib/api.js";
import {
  chooseAction,
  editOneField,
  expectActionsAbsent,
  linkedDriverMe,
  withHistory,
} from "../../test/entityActions.js";
import { duesServer, expectOneRequest } from "../../test/duesServer.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { CustomerDetailScreen } from "./CustomerDetailScreen.js";

const customer: CustomerResponse = {
  id: "c1",
  customerType: "organisation",
  name: "Acme Tours",
  nic: null,
  registrationNo: "PV-123",
  contactPerson: "Nimali",
  mobile: "0771234567",
  address: "Galle Road",
};

const due: LeaseObligationRow = {
  id: "o1",
  kind: "rent",
  dueOn: "2026-08-01",
  effectiveDueOn: "2026-08-01",
  amountMinor: "500000",
  settledMinor: "100000",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "part_paid",
};

const payments: ListPaymentsResponse = [
  {
    id: "p1",
    direction: "received",
    partyType: "customer",
    partyCustomerId: "c1",
    partyDriverId: null,
    partyUserId: null,
    amountMinor: "100000",
    occurredOn: "2026-08-03",
    method: null,
    reference: null,
    status: "active",
  },
];

const writeOffs: ListWriteOffsResponse = [
  {
    id: "wo1",
    obligationId: "o1",
    partyType: "customer",
    partyCustomerId: "c1",
    partyDriverId: null,
    vehicleId: "v1",
    amountMinor: "400000",
    reason: "Customer disappeared",
    writtenOffOn: "2026-08-10",
    voidedAt: null,
    voidedReason: null,
    replacesId: null,
  },
];

const manager = { userId: "u1", businessId: "b1", role: "manager" as const };
const owner = { userId: "u1", businessId: "b1", role: "owner" as const };

function baseGet(deposits: ListCustomerDepositsResponse = [], who: CustomerResponse = customer) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(who);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([due]);
    if (path === "/api/customer/c1/payment") return Promise.resolve(payments);
    if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
    if (path === "/api/customer/c1/deposit") return Promise.resolve(deposits);
    throw new Error(`unexpected path ${path}`);
  });
  return get;
}

test("GAP-22: renders customer details, outstanding dues and payment history", async () => {
  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, {
    get: baseGet(),
  });

  expect(await screen.findByRole("heading", { name: "Acme Tours" })).toBeInTheDocument();
  expect(screen.getByText("Organisation")).toBeInTheDocument();
  expect(screen.getByText("PV-123")).toBeInTheDocument();
  expect(screen.getByText("Outstanding dues · 1")).toBeInTheDocument();
  expect(screen.getByText(/Part paid/)).toBeInTheDocument();
  expect(screen.getAllByText("Rs 4,000").length).toBeGreaterThan(0);
  expect(screen.getByText("Payments · 1")).toBeInTheDocument();
  expect(screen.getByText("Received")).toBeInTheDocument();
  expect(screen.getByText("Rs 1,000")).toBeInTheDocument();
});

test("GAP-146: a customer can be archived from customer detail with a reason", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({ ...customer, archivedAt: "2026-08-20T00:00:00.000Z" });
  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, {
    get: baseGet(),
    post,
  });

  expect(await screen.findByText("Active")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Customer actions" }));
  await user.click(await screen.findByRole("button", { name: "Archive customer" }));
  expect(await screen.findByText("Archive customer?")).toBeInTheDocument();
  await user.type(screen.getByLabelText("Reason"), "Duplicate customer");
  await user.click(screen.getByRole("button", { name: "Archive customer" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/customer/c1/archive", {
      reason: "Duplicate customer",
    }),
  );
});

test("GAP-146: an archived customer can be unarchived from customer detail", async () => {
  const user = userEvent.setup();
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") {
      return Promise.resolve({ ...customer, archivedAt: "2026-08-20T00:00:00.000Z" });
    }
    if (path === "/api/customer/c1/obligation") return Promise.resolve([]);
    if (path === "/api/customer/c1/payment") return Promise.resolve([]);
    if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
    throw new Error(`unexpected path ${path}`);
  });
  const post = vi.fn().mockResolvedValue({ ...customer, archivedAt: null });
  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, { get, post });

  expect(await screen.findByText("Archived")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Customer actions" }));
  await user.click(await screen.findByRole("button", { name: "Unarchive customer" }));
  expect(await screen.findByText("Unarchive customer?")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Unarchive customer" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/api/customer/c1/unarchive", {}));
});

test("§7.11: an outstanding due shows a due-age chip, matching the ageing report's own buckets", async () => {
  // vi.setSystemTime alone (no vi.useFakeTimers()) mocks Date without
  // touching setTimeout — Testing Library's async findBy* utilities need
  // real timers to poll, and fake timers here previously hung every test
  // after this one.
  vi.setSystemTime(new Date("2026-08-20T08:00:00Z"));
  try {
    renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, {
      get: baseGet(),
    });

    // due.effectiveDueOn is 2026-08-01; 19 days late lands in the "1-30"
    // bucket — the same boundaries listAgeingBuckets uses server-side.
    expect(await screen.findByText("1–30 days")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

/**
 * PR #60's own review (gitar-bot): `computeAgeingBucket` must bucket off
 * `effectiveDueOn`, not `dueOn` — every current obligation-insert path sets
 * them equal (so this diverging case cannot happen live yet), but the
 * fields are structurally two different columns and this pins the chip to
 * the right one regardless. `dueOn` set 19 days late (would read "1-30"),
 * `effectiveDueOn` set 80 days late — if the chip ever regresses to
 * bucketing off `dueOn`, this fails.
 */
test("the due-age chip buckets off effectiveDueOn, not dueOn, even when the two diverge", async () => {
  vi.setSystemTime(new Date("2026-08-20T08:00:00Z"));
  try {
    const divergentDue: LeaseObligationRow = {
      ...due,
      dueOn: "2026-08-01",
      effectiveDueOn: "2026-06-01",
    };
    const get = vi.fn();
    get.mockImplementation((path: string) => {
      if (path === "/api/customer/c1") return Promise.resolve(customer);
      if (path === "/api/customer/c1/obligation") return Promise.resolve([divergentDue]);
      if (path === "/api/customer/c1/payment") return Promise.resolve(payments);
      if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
      throw new Error(`unexpected path ${path}`);
    });

    renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, { get });

    expect(await screen.findByText("61–90 days")).toBeInTheDocument();
    expect(screen.queryByText("1–30 days")).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

/** GAP-115: `duesState.kind === "error"` had no test — only the payments query's own failure branch did, leaving this screen's other `useQueryState` error path unverified. */
test("GAP-115/GAP-101: a failed customer dues read shows a scoped failure", async () => {
  const get = baseGet();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-dues"));
    }
    if (path === "/api/customer/c1/payment") return Promise.resolve(payments);
    if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
    throw new Error(`unexpected path ${path}`);
  });

  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, { get });

  expect(
    await screen.findByText("Something went wrong loading this customer's dues."),
  ).toBeInTheDocument();
  expect(screen.queryByText("Loading dues…")).not.toBeInTheDocument();
});

test("GAP-101: a failed customer payment history read shows a scoped failure", async () => {
  const get = baseGet();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([due]);
    if (path === "/api/customer/c1/payment") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-payment"));
    }
    if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
    throw new Error(`unexpected path ${path}`);
  });

  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, { get });

  expect(
    await screen.findByText("Something went wrong loading this customer's payments."),
  ).toBeInTheDocument();
  expect(screen.queryByText("Loading payments…")).not.toBeInTheDocument();
});

test("collect payment reuses the party-level payment write and refreshes customer money reads", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    id: "p2",
    amountMinor: "400000",
    occurredOn: "2026-08-11",
    allocations: [],
    unallocatedMinor: "0",
  });
  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, {
    get: baseGet(),
    post,
  });

  await user.click(await screen.findByRole("button", { name: "Collect payment" }));
  expect(await screen.findByRole("textbox", { name: "Amount received" })).toBeInTheDocument();
  for (const digit of "400000") {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await byKey(user).click(screen.getByRole("button", { name: "Confirm" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/payment",
      expect.objectContaining({
        partyType: "customer",
        partyId: "c1",
        amountMinor: "400000",
      }),
    ),
  );
});

test("GAP-144: collecting payment here also invalidates Home's own receivables read", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    id: "p2",
    amountMinor: "400000",
    occurredOn: "2026-08-11",
    allocations: [],
    unallocatedMinor: "0",
  });
  const { queryClient } = renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    {
      get: baseGet(),
      post,
    },
  );
  queryClient.setQueryData(["reports", "receivables"], [{ partyId: "c1" }]);

  await user.click(await screen.findByRole("button", { name: "Collect payment" }));
  await screen.findByRole("textbox", { name: "Amount received" });
  for (const digit of "400000") {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await byKey(user).click(screen.getByRole("button", { name: "Confirm" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalled());
  expect(queryClient.getQueryState(["reports", "receivables"])?.isInvalidated).toBe(true);
});

test("UC-90/GAP-148: an owner can write off a vehicle-linked standalone customer balance from customer detail", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([]);
    if (path === "/api/customer/c1/payment") return Promise.resolve([]);
    if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
    if (path === "/api/vehicle") {
      return Promise.resolve([
        {
          id: "v1",
          registration: "CAB-1234",
          vehicleType: "Car",
          lifecycle: "active",
          arrangement: "A",
          serviceIntervalKm: null,
        },
      ]);
    }
    throw new Error(`unexpected path ${path}`);
  });
  const postCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const post = vi.fn().mockImplementation((path: string, body: Record<string, unknown>) => {
    postCalls.push({ path, body });
    return Promise.resolve({
      id: "wo-standalone",
      obligationId: null,
      partyType: "customer",
      partyCustomerId: "c1",
      partyDriverId: null,
      vehicleId: "v1",
      amountMinor: "400000",
      reason: "Bad debt after review",
      writtenOffOn: "2026-08-20",
      voidedAt: null,
      voidedReason: null,
      replacesId: null,
    });
  });
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get, post },
    undefined,
    owner,
  );

  await screen.findByRole("heading", { name: "Acme Tours" });
  await user.click(screen.getByRole("button", { name: "Customer actions" }));
  await user.click(await screen.findByRole("button", { name: "Write off balance" }));
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  for (const digit of "400000") {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.type(screen.getByLabelText("Reason"), "Bad debt after review");
  await user.click(await screen.findByRole("button", { name: "Choose vehicle" }));
  await user.click(await screen.findByText("CAB-1234"));
  await user.click(screen.getByRole("button", { name: "Write off" }));

  await vi.waitFor(() => expect(postCalls.length).toBeGreaterThan(0));
  const writeOffCall = postCalls.find(({ path }) => path === "/api/write-off");
  if (writeOffCall === undefined) throw new Error("expected customer write-off request");
  expect(writeOffCall.body).toMatchObject({
    partyType: "customer",
    partyCustomerId: "c1",
    vehicleId: "v1",
    amountMinor: "400000",
    reason: "Bad debt after review",
  });
  expect(writeOffCall.body).toHaveProperty(
    "writtenOffOn",
    expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  );
  expect(writeOffCall.body).not.toHaveProperty("obligationId");
});

test("UC-90/GAP-148: an owner can recover a customer write-off from customer detail", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([]);
    if (path === "/api/customer/c1/payment") return Promise.resolve([]);
    if (path.startsWith("/api/write-off?")) return Promise.resolve(writeOffs);
    throw new Error(`unexpected path ${path}`);
  });
  const postCalls: Array<{ path: string; body: unknown }> = [];
  const post = vi.fn().mockImplementation((path: string, body: unknown) => {
    postCalls.push({ path, body });
    return Promise.resolve({
      id: "wor1",
      writeOffId: "wo1",
      paymentId: "p-recovery",
      amountMinor: "100000",
      replacesId: null,
    });
  });
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get, post },
    undefined,
    owner,
  );

  expect(await screen.findByText("Written off losses · 1")).toBeInTheDocument();
  expect(screen.getByText("Customer disappeared")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Record recovery" }));
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  for (const digit of "100000") {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  const recoveryButtons = screen.getAllByRole("button", { name: "Record recovery" });
  const recoverySubmit = recoveryButtons.at(-1);
  if (recoverySubmit === undefined) throw new Error("expected recovery submit button");
  await user.click(recoverySubmit);

  await vi.waitFor(() => expect(postCalls.length).toBeGreaterThan(0));
  const recoveryCall = postCalls.find(({ path }) => path === "/api/write-off/wo1/recovery");
  if (recoveryCall === undefined) throw new Error("expected write-off recovery request");
  expect(recoveryCall.body).toMatchObject({ amountMinor: "100000" });
  expect(recoveryCall.body).toHaveProperty(
    "occurredOn",
    expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  );
});

test("GAP-147/GAP-148: an owner can void a customer write-off from customer detail", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([]);
    if (path === "/api/customer/c1/payment") return Promise.resolve([]);
    if (path.startsWith("/api/write-off?")) return Promise.resolve(writeOffs);
    throw new Error(`unexpected path ${path}`);
  });
  const post = vi.fn().mockResolvedValue({
    id: "wo1",
    voidedAt: "2026-08-20T00:00:00.000Z",
  });
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get, post },
    undefined,
    owner,
  );

  expect(await screen.findByText("Written off losses · 1")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Void write-off" }));
  await user.type(screen.getByLabelText("Reason"), "Entered against the wrong customer");
  const voidButtons = screen.getAllByRole("button", { name: "Void write-off" });
  const voidSubmit = voidButtons.at(-1);
  if (voidSubmit === undefined) throw new Error("expected void write-off submit button");
  await user.click(voidSubmit);

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/write-off/wo1/void", {
      reason: "Entered against the wrong customer",
    }),
  );
});

test("GAP-155: a manager sees the write-off section and can record a recovery, but not void", async () => {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([due]);
    if (path === "/api/customer/c1/payment") return Promise.resolve(payments);
    // listWriteOffsHandler is dailyOperations (GAP-155) — the same gate as
    // recording the recovery it exists to serve for a manager — so unlike
    // the pre-GAP-155 shape this request now succeeds for a manager.
    if (path.startsWith("/api/write-off?")) return Promise.resolve(writeOffs);
    throw new Error(`unexpected path ${path}`);
  });

  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get },
    undefined,
    manager,
  );

  expect(await screen.findByText("Written off losses · 1")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record recovery" })).toBeInTheDocument();
  // Voiding stays writeOffOrWaiveAboveThreshold (owners only) — unaffected
  // by GAP-155, which only widened who can see, not who can void.
  expect(screen.queryByRole("button", { name: "Void write-off" })).not.toBeInTheDocument();
});

test("GAP-147: a manager can void a post-closure charge, but not an ordinary rent due", async () => {
  const user = userEvent.setup();
  const charge: LeaseObligationRow = {
    id: "o2",
    kind: "post_closure_charge",
    dueOn: "2026-08-15",
    effectiveDueOn: "2026-08-15",
    amountMinor: "50000",
    settledMinor: "0",
    waivedMinor: "0",
    writtenOffMinor: "0",
    status: "pending",
  };
  const post = vi.fn().mockResolvedValue({ voidedAt: "2026-08-20T00:00:00.000Z" });
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([due, charge]);
    if (path === "/api/customer/c1/payment") return Promise.resolve([]);
    if (path.startsWith("/api/write-off?")) return Promise.resolve([]);
    throw new Error(`unexpected path ${path}`);
  });
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get, post },
    undefined,
    manager,
  );

  expect(await screen.findByText("Outstanding dues · 2")).toBeInTheDocument();
  const voidButtons = screen.getAllByRole("button", { name: "Void charge" });
  // Exactly one: the post_closure_charge row, never the ordinary rent due
  // (INV-36 §3.10 -- every other kind corrects at its own source).
  expect(voidButtons).toHaveLength(1);

  await user.click(voidButtons[0] as HTMLElement);
  await user.type(screen.getByLabelText("Reason"), "Entered against the wrong lease");
  const submitButtons = screen.getAllByRole("button", { name: "Void charge" });
  const submit = submitButtons.at(-1);
  if (submit === undefined) throw new Error("expected void submit button");
  await user.click(submit);

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/obligation/o2/void", {
      reason: "Entered against the wrong lease",
    }),
  );
});

test("GAP-147: View recoveries opens the recoveries sheet for the right write-off", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/customer/c1/obligation") return Promise.resolve([]);
    if (path === "/api/customer/c1/payment") return Promise.resolve([]);
    if (path.startsWith("/api/write-off?")) return Promise.resolve(writeOffs);
    if (path === "/api/write-off/wo1/recovery") return Promise.resolve([]);
    throw new Error(`unexpected path ${path}`);
  });
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get },
    undefined,
    owner,
  );

  expect(await screen.findByText("Written off losses · 1")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "View recoveries" }));

  expect(await screen.findByText("No recoveries recorded yet.")).toBeInTheDocument();
  expect(get.mock.calls.some((call) => call[0] === "/api/write-off/wo1/recovery")).toBe(true);
});

/**
 * GAP-231: two deposits — one on hold after its lease closed (a Rs 50
 * retain already against it, the rest due back on 25 Aug), one from an
 * earlier lease paid back in full, whose own mistaken top-up was voided and
 * stays visible struck through.
 */
const customerDeposits: ListCustomerDepositsResponse = [
  {
    id: "dep2",
    leaseId: "l2",
    status: "hold_window",
    heldMinor: "15000",
    holdReleaseDate: "2026-08-25",
    lease: {
      status: "closed",
      startDate: "2026-07-12",
      endDate: "2026-08-11",
      vehicleRegistration: "WP CAB-1234",
    },
    movements: [
      {
        id: "m22",
        movementType: "retained",
        amountMinor: "5000",
        occurredOn: "2026-08-12",
        reason: "Scratched bumper",
        belongsToPeriodStart: null,
        voidedAt: null,
        voidedReason: null,
      },
      {
        id: "m21",
        movementType: "taken",
        amountMinor: "20000",
        occurredOn: "2026-07-12",
        reason: null,
        belongsToPeriodStart: null,
        voidedAt: null,
        voidedReason: null,
      },
    ],
  },
  {
    id: "dep1",
    leaseId: "l1",
    status: "released",
    heldMinor: "0",
    holdReleaseDate: "2026-06-25",
    lease: {
      status: "closed",
      startDate: "2026-06-01",
      endDate: "2026-06-11",
      vehicleRegistration: "WP KA-0001",
    },
    movements: [
      {
        id: "m12",
        movementType: "refunded",
        amountMinor: "20000",
        occurredOn: "2026-06-25",
        reason: null,
        belongsToPeriodStart: null,
        voidedAt: null,
        voidedReason: null,
      },
      {
        id: "m13",
        movementType: "topped_up",
        amountMinor: "3000",
        occurredOn: "2026-06-20",
        reason: null,
        belongsToPeriodStart: null,
        voidedAt: "2026-06-21T00:00:00.000Z",
        voidedReason: "Entered twice",
      },
      {
        id: "m11",
        movementType: "taken",
        amountMinor: "20000",
        occurredOn: "2026-06-01",
        reason: null,
        belongsToPeriodStart: null,
        voidedAt: null,
        voidedReason: null,
      },
    ],
  },
];

const getWithDeposits = baseGet;

test("GAP-231: a manager sees every deposit the customer handed over, with its movements, in the driver screen's words", async () => {
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get: getWithDeposits(customerDeposits) },
    undefined,
    manager,
  );

  expect(await screen.findByText("Deposits · 2")).toBeInTheDocument();
  // The open one first, its held figure shown; the finished one in words only.
  expect(screen.getByText("Held deposit")).toBeInTheDocument();
  expect(screen.getByText("Still held, never income")).toBeInTheDocument();
  expect(screen.getByText("Rs 150")).toBeInTheDocument();
  expect(screen.getByText("Past deposit")).toBeInTheDocument();
  expect(screen.getByText("Nothing held — paid back")).toBeInTheDocument();
  // A voided movement stays, struck through, with its reason — and no Void.
  expect(screen.getByText(/Entered twice/)).toBeInTheDocument();
  // Every live movement is voidable: two on the held deposit, two on the past one.
  expect(screen.getAllByRole("button", { name: /Void deposit movement/ })).toHaveLength(4);
});

test("GAP-231: voiding a customer's deposit movement posts to that deposit and says whose history keeps the row", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    id: "m22",
    voidedAt: "2026-08-20T00:00:00.000Z",
    deposit: {
      id: "dep2",
      partyType: "customer",
      partyCustomerId: "c1",
      partyDriverId: null,
      status: "hold_window",
      heldMinor: "20000",
    },
  });
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get: getWithDeposits(customerDeposits), post },
    undefined,
    manager,
  );

  await user.click(
    await screen.findByRole("button", {
      name: "Void deposit movement: Retained Rs 50 from 12 Aug 2026, WP CAB-1234 lease from 12 Jul 2026",
    }),
  );
  expect(await screen.findByText(/in the customer's history/)).toBeInTheDocument();
  await user.type(screen.getByLabelText("Reason"), "Retained on the wrong lease");
  await user.click(screen.getByRole("button", { name: "Void movement" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/deposit/dep2/movement/m22/void", {
      reason: "Retained on the wrong lease",
    }),
  );
});

test("GAP-231: a refused void (VOID_BLOCKED) is shown in the sheet, in the server's words", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "VOID_BLOCKED",
        "Money has already been drawn out of this deposit against this amount — void those first",
        "req-1",
      ),
    );
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get: getWithDeposits(customerDeposits), post },
    undefined,
    manager,
  );

  await user.click(
    await screen.findByRole("button", {
      name: "Void deposit movement: Taken Rs 200 from 12 Jul 2026, WP CAB-1234 lease from 12 Jul 2026",
    }),
  );
  await user.type(screen.getByLabelText("Reason"), "Wrong amount");
  await user.click(screen.getByRole("button", { name: "Void movement" }));

  expect(
    await screen.findByText(/Money has already been drawn out of this deposit/),
  ).toBeInTheDocument();
});

test("GAP-231: a customer with no deposit says so, never an empty gap", async () => {
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get: getWithDeposits([]) },
    undefined,
    manager,
  );

  expect(await screen.findByText("No deposit taken.")).toBeInTheDocument();
});

test("GAP-231: without a known role the deposit read is not made (it is dailyOperations-gated)", async () => {
  const get = baseGet();
  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, { get });

  expect(await screen.findByText("Payments · 1")).toBeInTheDocument();
  expect(get).not.toHaveBeenCalledWith("/api/customer/c1/deposit");
  expect(screen.queryByText(/Deposits ·/)).not.toBeInTheDocument();
});

test("GAP-231 follow-up: a customer's finished deposit with no live refund says only that nothing is held", async () => {
  const [, paidBack] = customerDeposits;
  if (paidBack === undefined) throw new Error("fixture");
  const notPaidBack = {
    ...paidBack,
    // Its refund voided, and its taken too — `released` with nothing live.
    movements: paidBack.movements.map((m) => ({
      ...m,
      voidedAt: m.voidedAt ?? "2026-06-30T00:00:00.000Z",
      voidedReason: m.voidedReason ?? "Recorded in error",
    })),
  };
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get: getWithDeposits([notPaidBack]) },
    undefined,
    manager,
  );

  expect(await screen.findByText("Past deposit")).toBeInTheDocument();
  expect(screen.getByText("Nothing held")).toBeInTheDocument();
  expect(screen.queryByText(/paid back/)).not.toBeInTheDocument();
});

/** A deposit still `held` — on a lease closed out (B1) or still running — built from the fixture's open one. */
function heldDeposit(
  leaseStatus: "active" | "closed",
  movements = customerDeposits[0]?.movements ?? [],
) {
  const [onHold] = customerDeposits;
  if (onHold === undefined) throw new Error("fixture");
  return {
    ...onHold,
    id: "dep3",
    leaseId: "l3",
    status: "held" as const,
    heldMinor: "20000",
    holdReleaseDate: null,
    lease: {
      status: leaseStatus,
      startDate: "2026-09-01",
      endDate: leaseStatus === "closed" ? "2026-09-30" : null,
      vehicleRegistration: "WP NB-7777",
    },
    movements,
  };
}

function renderCustomerDeposits(
  deposits: ListCustomerDepositsResponse,
  post = vi.fn(),
  who: CustomerResponse = customer,
) {
  renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    { get: baseGet(deposits, who), post },
    undefined,
    manager,
  );
  return { post, user: userEvent.setup() };
}

test("GAP-231 review (F3): each deposit card names its vehicle, its lease dates and when a hold is due back", async () => {
  renderCustomerDeposits([...customerDeposits, heldDeposit("active")]);

  expect(await screen.findByText("Deposits · 3")).toBeInTheDocument();
  expect(screen.getByText("WP CAB-1234 · lease 12 Jul 2026 to 11 Aug 2026")).toBeInTheDocument();
  expect(screen.getByText("Due back 25 Aug 2026")).toBeInTheDocument();
  expect(screen.getByText("WP KA-0001 · lease 1 Jun 2026 to 11 Jun 2026")).toBeInTheDocument();
  expect(
    screen.getByText("WP NB-7777 · lease from 1 Sept 2026, still running"),
  ).toBeInTheDocument();
  // Only a deposit on hold has a date it is due back.
  expect(screen.getAllByText(/^Due back/)).toHaveLength(1);
  // Two deposits with the same movements on one screen: no two Void buttons share a name.
  const names = screen
    .getAllByRole("button", { name: /Void deposit movement/ })
    .map((b) => b.getAttribute("aria-label"));
  expect(new Set(names).size).toBe(names.length);
});

test("GAP-231 review (B1): a deposit back to held on a closed-out lease is settled from here, through closure's own settle step", async () => {
  const { post, user } = renderCustomerDeposits([heldDeposit("closed")]);
  post.mockResolvedValue({
    depositId: "dep3",
    status: "released",
    heldMinor: "0",
    holdReleaseDate: null,
  });

  await user.click(
    await screen.findByRole("button", {
      name: "Settle deposit, WP NB-7777 lease from 1 Sept 2026",
    }),
  );
  // Retaining part leaves the rest held — and this screen, not the release list, is where it is.
  await user.click(await screen.findByRole("button", { name: "Retain" }));
  expect(screen.getByText(/stays held, ready to refund from here/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Refund" }));
  await user.click(screen.getByRole("button", { name: "Refund the deposit" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/lease/l3/settle-deposit",
      expect.objectContaining({ action: "refund" }),
    ),
  );
});

test("GAP-231 review: a deposit on hold with money in it is released from here too, through the release endpoint", async () => {
  const { post, user } = renderCustomerDeposits(customerDeposits);
  post.mockResolvedValue({ depositId: "dep2", status: "released", heldMinor: "0" });

  await user.click(
    await screen.findByRole("button", {
      name: "Settle deposit, WP CAB-1234 lease from 12 Jul 2026",
    }),
  );
  await user.click(await screen.findByRole("button", { name: "Refund the deposit" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/deposit/dep2/release",
      expect.objectContaining({ action: "refund" }),
    ),
  );
  // The finished one has nothing to settle.
  expect(screen.getAllByRole("button", { name: /^Settle deposit/ })).toHaveLength(1);
});

test("M-58: a top-up being entered across midnight keeps its date and its details", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T18:28:00Z") });
  try {
    const { user } = renderCustomerDeposits([heldDeposit("active")]);
    await user.click(await screen.findByRole("button", { name: /^Top up deposit/ }));
    await user.type(await screen.findByLabelText(/Reason/), "Second half");
    vi.setSystemTime(new Date("2026-12-31T18:31:00Z"));
    await user.click(screen.getByLabelText("Movement"));
    expect(screen.getByLabelText(/^Date:/)).toHaveValue("2026-12-31");
    expect(screen.getByLabelText(/Reason/)).toHaveValue("Second half");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(await screen.findByRole("button", { name: /^Top up deposit/ }));
    expect(await screen.findByLabelText(/^Date:/)).toHaveValue("2027-01-01");
  } finally {
    vi.useRealTimers();
  }
});

test("GAP-231 review (B1b): a deposit on a running lease is never settled from here — closure owns that — but can be topped up", async () => {
  const { post, user } = renderCustomerDeposits([heldDeposit("active")]);
  post.mockResolvedValue({});

  expect(await screen.findByText("Held deposit")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Settle deposit/ })).not.toBeInTheDocument();

  await user.click(
    screen.getByRole("button", { name: "Top up deposit, WP NB-7777 lease from 1 Sept 2026" }),
  );
  // A top-up is the only movement this screen records: a voided handover amount is entered again this way.
  const movement = await screen.findByLabelText("Movement");
  expect(Array.from((movement as HTMLSelectElement).options).map((o) => o.text)).toEqual([
    "Top up",
  ]);
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Record movement" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/deposit/dep3/movement",
      expect.objectContaining({ movementType: "topped_up", amountMinor: "5" }),
    ),
  );
});

test("GAP-231 review: a finished deposit offers no settle and no top-up", async () => {
  const [, paidBack] = customerDeposits;
  if (paidBack === undefined) throw new Error("fixture");
  renderCustomerDeposits([paidBack]);

  expect(await screen.findByText("Past deposit")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Settle deposit/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Top up deposit/ })).not.toBeInTheDocument();
});

test("GAP-231 review: no Void for a movement this screen cannot enter again (applied, reduced)", async () => {
  const [onHold] = customerDeposits;
  if (onHold === undefined) throw new Error("fixture");
  const live = { belongsToPeriodStart: null, reason: null, voidedAt: null, voidedReason: null };
  renderCustomerDeposits([
    heldDeposit("closed", [
      {
        ...live,
        id: "m33",
        movementType: "applied",
        amountMinor: "3000",
        occurredOn: "2026-09-30",
      },
      {
        ...live,
        id: "m32",
        movementType: "reduced",
        amountMinor: "2000",
        occurredOn: "2026-09-15",
      },
      ...onHold.movements,
    ]),
  ]);

  expect(await screen.findByText("Applied")).toBeInTheDocument();
  expect(screen.getByText("Reduced")).toBeInTheDocument();
  const names = screen
    .getAllByRole("button", { name: /Void deposit movement/ })
    .map((b) => b.getAttribute("aria-label") ?? "");
  expect(names).toHaveLength(2);
  expect(names.some((n) => /Applied|Reduced/.test(n))).toBe(false);
});

test("GAP-231 review (F1): an archived customer's deposits are shown, but nothing on them can be voided, settled or topped up", async () => {
  renderCustomerDeposits([...customerDeposits, heldDeposit("active")], vi.fn(), {
    ...customer,
    archivedAt: "2026-09-01T00:00:00.000Z",
  });

  expect(await screen.findByText("Deposits · 3")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Void deposit movement/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Settle deposit/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Top up deposit/ })).not.toBeInTheDocument();
});

/** GAP-239/F-1.12: "Edit details" in Customer actions for a STAFF role — prefilled, PATCHes only the change. */
test("GAP-239: a manager edits an organisation's details from Customer actions", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue({ ...customer, registrationNo: "PV-124" });
  renderCustomer({ get: baseGet(), patch }, manager);

  expect(await screen.findByText("Active")).toBeInTheDocument();
  await editOneField(user, "Customer actions", {
    label: "Registration number",
    from: "PV-123",
    to: "PV-124",
    save: "Save customer details",
  });

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/customer/c1", { registrationNo: "PV-124" }),
  );
});

test("GAP-239: Edit details and Change history are not offered to a role without the capability", async () => {
  const user = userEvent.setup();
  renderCustomer({ get: baseGet() }, linkedDriverMe);

  expect(await screen.findByText("Active")).toBeInTheDocument();
  await expectActionsAbsent(user, "Customer actions", "Archive customer", [
    "Edit details",
    "Change history",
  ]);
});

test("GAP-239: Change history, via Customer actions, shows who changed what from what to what", async () => {
  const user = userEvent.setup();
  const get = withHistory(
    baseGet(),
    "/api/audit-log/customer/c1",
    { registration_no: "PV-123" },
    { registration_no: "PV-124" },
  );
  renderCustomer({ get }, manager);

  expect(await screen.findByText("Active")).toBeInTheDocument();
  await chooseAction(user, "Customer actions", "Change history");
  expect(
    await screen.findByText("Registration number changed from “PV-123” to “PV-124”"),
  ).toBeInTheDocument();
});

function renderCustomer(
  api: Parameters<typeof renderWithProviders>[1],
  me: Parameters<typeof renderWithProviders>[3],
) {
  return renderWithProviders(
    <CustomerDetailScreen customerId="c1" onBack={vi.fn()} />,
    api,
    undefined,
    me,
  );
}

test("GAP-290: on the customer screen, a due just collected cannot be collected again before the dues reload", async () => {
  const user = userEvent.setup();
  const server = duesServer(baseGet(), []);
  renderWithProviders(<CustomerDetailScreen customerId="c1" onBack={vi.fn()} />, server.api);
  const open = async () =>
    user.click(await screen.findByRole("button", { name: "Collect payment" }));
  await open();
  await user.click(await screen.findByRole("button", { name: "7" }));
  await user.click(screen.getByRole("button", { name: "0" }));
  await user.click(screen.getByRole("button", { name: "0" }));
  await expectOneRequest(user, server, open);
});
