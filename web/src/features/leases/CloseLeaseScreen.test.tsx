import { asBusinessDate } from "@fleetsettle/shared";
import type {
  ClosedLeaseFinalPeriodResponse,
  CustomerResponse,
  LeaseClosureSummaryResponse,
  LeaseDepositResponse,
  LeaseResponse,
} from "@fleetsettle/shared/schemas";
import { onlineManager } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError, NoAnswerError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { CloseLeaseScreen } from "./CloseLeaseScreen.js";

// PhotoCapture's own boundary mock (PhotoCapture.test.tsx) — createImageBitmap/
// OffscreenCanvas/Worker don't exist under jsdom.
vi.mock("../../lib/photo-pipeline.js", () => ({
  encodeWithWorkerTimeout: vi.fn((_file: File) =>
    Promise.resolve({ blob: new Blob(["fake"], { type: "image/jpeg" }), flagged: false }),
  ),
}));

const today = asBusinessDate("2026-07-15");

afterEach(() => {
  onlineManager.setOnline(true);
  Reflect.deleteProperty(Element.prototype, "scrollIntoView"); // jsdom has none
});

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

const emptySummary: LeaseClosureSummaryResponse = {
  unpaidObligations: [],
  totalUnpaidMinor: "0",
  openIncidents: [],
};

const finalPeriod: ClosedLeaseFinalPeriodResponse = {
  billingPeriodId: "bp1",
  obligationId: "o1",
  periodEnd: "2026-07-15",
  daysCount: 4,
  allowanceKm: 400,
  amountMinor: "900000",
};

const noop = () => {};

/** Every scoped read this screen fetches defaults to the lease/customer pair, the same `baseGet` convention `LeaseHubScreen.test.tsx` already established. */
/** The screen for lease `l1` with no-op callbacks — extracted 23 Dec 2026 for SonarCloud's duplication gate. */
function renderCloseLease(get: ReturnType<typeof vi.fn>, post: ReturnType<typeof vi.fn>) {
  renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={() => {}} onClosed={() => {}} />,
    { get, post },
  );
}

/** A fresh closure from step 1 to the deposit step: stop the clock, then Next past the summary and the condition. */
async function stopTheClockAndOpenTheDeposit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
}

function baseGet(overrides: Record<string, unknown> = {}) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path]);
    if (path === "/api/lease/l1") return Promise.resolve(lease);
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/lease/l1/closure-summary") return Promise.resolve(emptySummary);
    if (path === "/api/lease/l1/deposit")
      return Promise.resolve(null satisfies LeaseDepositResponse | null);
    // GAP-241: the Condition step and the deposit step both read the lease's
    // condition photos; default to none unless a test overrides the path.
    if (path.startsWith("/api/attachment")) return Promise.resolve([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  return get;
}

test("the happy path: no deposit, no closing reading, straight through to close-out", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/close") return Promise.resolve({ finalPeriod });
    if (path === "/api/lease/l1/close-out")
      return Promise.resolve({ ...lease, status: "closed" } satisfies LeaseResponse);
    return Promise.reject(new Error(`unexpected POST ${path}`));
  });
  const onClosed = vi.fn();
  renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={() => {}} onClosed={onClosed} />,
    { get, post },
  );

  expect(await screen.findByRole("heading", { name: "Acme Traders" })).toBeInTheDocument();
  expect(screen.getByText("Step 1 of 5 · Stop & final period")).toBeInTheDocument();
  // "Charge the days used" is the default finalPeriodMode.
  expect(screen.getByRole("button", { name: "Charge the days used" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await user.click(screen.getByRole("button", { name: "Stop the clock" }));

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/close", {
      closingDate: today,
      finalPeriodMode: "days_used",
    }),
  );

  // Step 2 — closure summary, plus the just-returned final period figure.
  expect(await screen.findByText("Step 2 of 5 · Closure summary")).toBeInTheDocument();
  expect(screen.getByText("This final period")).toBeInTheDocument();
  expect(screen.getByText("Rs 9,000")).toBeInTheDocument();
  // There is no stepping back over the posted stop — but the header's Back
  // still leaves the flow (second-round review 4f): a `closing` lease resumes
  // at this summary when reopened (GAP-233), so leaving never strands it.
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Stop the clock" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Step 3 of 5 · Condition")).toBeInTheDocument();
  // GAP-241/W-30: the handover set (none here) and the return-capture grid.
  expect(screen.getByText("At handover")).toBeInTheDocument();
  expect(screen.getByText("At return")).toBeInTheDocument();
  expect(screen.getByText(/nothing to compare against/)).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Step 4 of 5 · Deposit")).toBeInTheDocument();
  expect(screen.getByText("No deposit was taken on this lease.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Step 5 of 5 · Close out")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Close out" }));

  await waitFor(() => expect(post).toHaveBeenCalledWith("/api/lease/l1/close-out", {}));
  expect(onClosed).toHaveBeenCalledWith("v1");
});

test("W-30: a return photo captured at the Condition step uploads against the lease on leaving it", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/close") return Promise.resolve({ finalPeriod });
    return Promise.reject(new Error(`unexpected POST ${path}`));
  });
  const postBinary = vi.fn().mockResolvedValue({ id: "att-r" });
  renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={() => {}} onClosed={() => {}} />,
    { get, post, postBinary },
  );

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
  await user.click(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText("Step 3 of 5 · Condition")).toBeInTheDocument();

  await user.upload(
    screen.getByLabelText("Front file input"),
    new File(["fake"], "front.jpg", { type: "image/jpeg" }),
  );
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "Retake front photo" })).toBeInTheDocument(),
  );
  // Held until the manager leaves the step — nothing uploads mid-capture.
  expect(postBinary).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Next" }));

  await vi.waitFor(() => expect(postBinary).toHaveBeenCalled());
  const [path, , contentType] = postBinary.mock.calls[0] as [string, Blob, string];
  expect(path).toContain("kind=condition_return");
  expect(path).toContain("subjectType=lease");
  expect(path).toContain("subjectId=l1");
  expect(contentType).toBe("image/jpeg");
});

test("GAP-101: a failed deposit read offers Try again, never a silent 'no deposit' that skips a real settlement", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/deposit") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/lease/l1") return Promise.resolve(lease);
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/lease/l1/closure-summary") return Promise.resolve(emptySummary);
    if (path.startsWith("/api/attachment")) return Promise.resolve([]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  const post = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/close") return Promise.resolve({ finalPeriod });
    return Promise.reject(new Error(`unexpected POST ${path}`));
  });
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(await screen.findByRole("button", { name: "Next" }));

  expect(await screen.findByText("Step 4 of 5 · Deposit")).toBeInTheDocument();
  expect(
    await screen.findByText("Something went wrong loading this lease's deposit."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No deposit was taken on this lease.")).not.toBeInTheDocument();
  // The sticky primary action becomes "Try again" rather than "Next" —
  // proceeding would silently treat an unchecked deposit as none at all.
  // (QueryStateFailure's own inline retry button makes this two, not one.)
  expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
});

test("the closure summary lists unpaid dues and any open incident", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/lease/l1/closure-summary": {
      unpaidObligations: [
        {
          id: "o2",
          kind: "mileage_excess",
          dueOn: "2026-06-11",
          amountMinor: "150000",
          settledMinor: "0",
          waivedMinor: "0",
          writtenOffMinor: "0",
        },
      ],
      totalUnpaidMinor: "150000",
      openIncidents: [{ id: "i1", occurredOn: "2026-05-01", status: "open" }],
    } satisfies LeaseClosureSummaryResponse,
  });
  const post = vi.fn().mockResolvedValue({ finalPeriod });
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));

  expect(await screen.findByText("Total unpaid")).toBeInTheDocument();
  expect(screen.getAllByText("Rs 1,500")).toHaveLength(2); // the total, and the one due that makes it up
  expect(screen.getByText("Unpaid dues · 1")).toBeInTheDocument();
  expect(screen.getByText("Mileage excess")).toBeInTheDocument();
  expect(screen.getByText("Open incidents · 1")).toBeInTheDocument();
});

test("GAP-140: an unpaid due's row shows what's still outstanding, not the original gross amount, and trip_fare gets a real label", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/lease/l1/closure-summary": {
      unpaidObligations: [
        {
          id: "o3",
          kind: "trip_fare",
          dueOn: "2026-06-11",
          amountMinor: "56990",
          settledMinor: "145",
          waivedMinor: "0",
          writtenOffMinor: "0",
        },
      ],
      totalUnpaidMinor: "56845",
      openIncidents: [],
    } satisfies LeaseClosureSummaryResponse,
  });
  const post = vi.fn().mockResolvedValue({ finalPeriod });
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));

  expect(await screen.findByText("Trip fare")).toBeInTheDocument();
  expect(screen.queryByText("trip_fare")).not.toBeInTheDocument();
  // Total (Rs 568.45) and the one row's own outstanding figure must agree —
  // both net settledMinor, neither shows the gross Rs 569.90 amountMinor.
  expect(screen.getAllByText("Rs 568.45")).toHaveLength(2);
  expect(screen.queryByText("Rs 569.90")).not.toBeInTheDocument();
});

test("GAP-263: a part-written-off due shows what is still owed, so the dues add up to the total above them", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/lease/l1/closure-summary": {
      unpaidObligations: [
        {
          id: "o4",
          kind: "rent",
          dueOn: "2026-06-12",
          amountMinor: "7000000",
          settledMinor: "0",
          waivedMinor: "0",
          writtenOffMinor: "4000000",
        },
      ],
      totalUnpaidMinor: "3000000",
      openIncidents: [],
    } satisfies LeaseClosureSummaryResponse,
  });
  renderCloseLease(get, vi.fn().mockResolvedValue({ finalPeriod }));

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));

  expect(await screen.findByText("Unpaid dues · 1")).toBeInTheDocument();
  expect(screen.getAllByText("Rs 30,000")).toHaveLength(2);
  expect(screen.queryByText("Rs 70,000")).not.toBeInTheDocument();
});

test("GAP-101: a failed closure-summary read shows a failure notice, never an eternal spinner", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/closure-summary") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/lease/l1") return Promise.resolve(lease);
    if (path === "/api/customer/c1") return Promise.resolve(customer);
    if (path === "/api/lease/l1/deposit") return Promise.resolve(null);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  const post = vi.fn().mockResolvedValue({ finalPeriod });
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));

  expect(
    await screen.findByText("Something went wrong loading the closure summary."),
  ).toBeInTheDocument();
});

test("an agreed figure keeps Stop the clock disabled until an amount is entered", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({ finalPeriod });
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "An agreed figure" }));
  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Enter agreed amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeEnabled();

  await user.click(screen.getByRole("button", { name: "Stop the clock" }));

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/close", {
      closingDate: today,
      finalPeriodMode: "agreed",
      agreedAmountMinor: "5",
    }),
  );
});

test("reading the closing odometer now requires both a reading and a source before Stop the clock is enabled", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockResolvedValue({ finalPeriod });
  renderCloseLease(get, post);

  await user.click(await screen.findByText("Read the closing odometer now"));
  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeDisabled();

  await user.type(screen.getByLabelText("Closing odometer (km)"), "45200");
  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "In person" }));
  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeEnabled();

  await user.click(screen.getByRole("button", { name: "Stop the clock" }));

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/close", {
      closingDate: today,
      finalPeriodMode: "days_used",
      closingOdometerKm: 45200,
      odometerSource: "in_person",
    }),
  );
});

test("a rental with no mileage limit is not asked for a closing reading", async () => {
  const user = userEvent.setup();
  const free = { ...lease, mileageDailyLimitKm: null, mileageExcessRateMinor: null };
  const get = baseGet({ "/api/lease/l1": free });
  const post = vi.fn().mockResolvedValue({ finalPeriod });
  renderCloseLease(get, post);

  const stop = await screen.findByRole("button", { name: "Stop the clock" });
  expect(screen.queryByText("Read the closing odometer now")).not.toBeInTheDocument();
  await user.click(stop);
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/close", {
      closingDate: today,
      finalPeriodMode: "days_used",
    }),
  );
});

test("surfaces the server's error message on a failed close, and stays on step 0", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const post = vi.fn().mockRejectedValue(new Error("PERIOD_CLOSED"));
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));

  expect(await screen.findByText("PERIOD_CLOSED")).toBeInTheDocument();
  expect(screen.getByText("Step 1 of 5 · Stop & final period")).toBeInTheDocument();
});

test("a held deposit: retain requires an amount, then retaining everything held advances to close out", async () => {
  const user = userEvent.setup();
  const deposit: LeaseDepositResponse = {
    id: "d1",
    status: "held",
    heldMinor: "5",
    holdReleaseDate: null,
  };
  const get = baseGet({ "/api/lease/l1/deposit": deposit });
  const post = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/close") return Promise.resolve({ finalPeriod });
    if (path === "/api/lease/l1/settle-deposit")
      return Promise.resolve({
        depositId: "d1",
        status: "retained",
        heldMinor: "0",
        holdReleaseDate: null,
      });
    return Promise.reject(new Error(`unexpected POST ${path}`));
  });
  renderCloseLease(get, post);

  await stopTheClockAndOpenTheDeposit(user);

  expect(await screen.findByText("Step 4 of 5 · Deposit")).toBeInTheDocument();
  expect(screen.getByText("Currently held")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Retain" }));
  expect(screen.getByRole("button", { name: "Settle deposit" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Enter amount to retain" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(screen.getByRole("button", { name: "Settle deposit" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/settle-deposit", {
      action: "retain",
      amountMinor: "5",
      occurredOn: today,
    }),
  );

  expect(await screen.findByText("Step 5 of 5 · Close out")).toBeInTheDocument();
});

/**
 * GAP-232: retaining part of a deposit leaves the rest held. Advancing to
 * close out here would strand that money with no screen that could pay it
 * back — the step must stay open, show what is still held, and let the rest
 * be refunded.
 */
test("GAP-232 — retaining part keeps the deposit step open on what is left, and the rest can then be refunded", async () => {
  const user = userEvent.setup();
  let deposit: LeaseDepositResponse = {
    id: "d1",
    status: "held",
    heldMinor: "3000000",
    holdReleaseDate: null,
  };
  const get = baseGet();
  const baseImpl = get.getMockImplementation() as (path: string) => Promise<unknown>;
  get.mockImplementation((path: string) =>
    path === "/api/lease/l1/deposit" ? Promise.resolve(deposit) : baseImpl(path),
  );
  const post = vi.fn().mockImplementation((path: string, body: { action: string }) => {
    if (path === "/api/lease/l1/close") return Promise.resolve({ finalPeriod });
    if (path === "/api/lease/l1/settle-deposit" && body.action === "retain") {
      deposit = { ...deposit, heldMinor: "2500000" };
      return Promise.resolve({
        depositId: "d1",
        status: "held",
        heldMinor: "2500000",
        holdReleaseDate: null,
      });
    }
    if (path === "/api/lease/l1/settle-deposit" && body.action === "refund") {
      deposit = { ...deposit, status: "released", heldMinor: "0" };
      return Promise.resolve({
        depositId: "d1",
        status: "released",
        heldMinor: "0",
        holdReleaseDate: null,
      });
    }
    return Promise.reject(new Error(`unexpected POST ${path}`));
  });
  renderCloseLease(get, post);

  await stopTheClockAndOpenTheDeposit(user);
  expect(await screen.findByText("Rs 30,000")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Retain" }));
  await user.click(screen.getByRole("button", { name: "Enter amount to retain" }));
  // Rs 5,000 — the pad builds minor units from the right.
  for (const key of ["5", "0", "0", "0", "0", "0"]) {
    await user.click(screen.getByRole("button", { name: key }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/settle-deposit", {
      action: "retain",
      amountMinor: "500000",
      occurredOn: today,
    }),
  );

  // Still on the deposit step, now showing the 25,000 left.
  expect(await screen.findByRole("status")).toHaveTextContent("Choose what happens to the rest");
  expect(screen.getByText("Step 4 of 5 · Deposit")).toBeInTheDocument();
  expect(await screen.findByText("Rs 25,000")).toBeInTheDocument();

  // GAP-232 review (C): no action is pre-selected for the rest, so a second
  // tap on the same spot cannot pay the remainder out by accident.
  for (const name of ["Refund", "Retain", "Hold"]) {
    expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  }
  expect(screen.getByRole("button", { name: "Settle deposit" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  expect(post).toHaveBeenCalledTimes(2); // the close, and the retain — nothing more

  await user.click(screen.getByRole("button", { name: "Refund" }));
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  await waitFor(() =>
    expect(post).toHaveBeenLastCalledWith("/api/lease/l1/settle-deposit", {
      action: "refund",
      occurredOn: today,
    }),
  );
  expect(await screen.findByText("Step 5 of 5 · Close out")).toBeInTheDocument();
});

/**
 * GAP-233: a lease stopped earlier and left mid-way is `closing` on the
 * server — "Stop the clock" already happened and `closeLease` refuses it
 * again. The screen must resume at the closure summary (INV-18: never the
 * deposit blind), never offer step 0 a second time.
 */
test("GAP-233 — a lease already closing resumes at the closure summary, and its deposit can still be settled", async () => {
  const user = userEvent.setup();
  const deposit: LeaseDepositResponse = {
    id: "d1",
    status: "held",
    heldMinor: "2500000",
    holdReleaseDate: null,
  };
  const get = baseGet({
    "/api/lease/l1": { ...lease, status: "closing", endDate: "2026-07-10" },
    "/api/lease/l1/deposit": deposit,
  });
  const post = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/lease/l1/settle-deposit")
      return Promise.resolve({
        depositId: "d1",
        status: "released",
        heldMinor: "0",
        holdReleaseDate: null,
      });
    return Promise.reject(new Error(`unexpected POST ${path}`));
  });
  renderCloseLease(get, post);

  expect(await screen.findByText("Step 2 of 5 · Closure summary")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Stop the clock" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Rs 25,000")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Refund" }));
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/lease/l1/settle-deposit", {
      action: "refund",
      occurredOn: today,
    }),
  );
  expect(await screen.findByText("Step 5 of 5 · Close out")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalledWith("/api/lease/l1/close", expect.anything());
});

test("GAP-233 — resumed with the deposit already on hold, the deposit step says so and moves on without settling", async () => {
  const user = userEvent.setup();
  const deposit: LeaseDepositResponse = {
    id: "d1",
    status: "hold_window",
    heldMinor: "2500000",
    holdReleaseDate: "2026-08-09",
  };
  const get = baseGet({
    "/api/lease/l1": { ...lease, status: "closing", endDate: "2026-07-10" },
    "/api/lease/l1/deposit": deposit,
  });
  const post = vi.fn().mockRejectedValue(new Error("unexpected POST"));
  renderCloseLease(get, post);

  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(
    await screen.findByText(
      "This deposit is on hold until 9 Aug 2026. Release it from Deposits to release — early, if you need to.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Settle deposit" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Step 5 of 5 · Close out")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

/** Second-round review (4a): no step renders — and "Stop the clock" is never live — until the lease read settles. */
test("nothing but a loading line shows until the lease read settles", async () => {
  const get = baseGet();
  const baseImpl = get.getMockImplementation() as (path: string) => Promise<unknown>;
  get.mockImplementation((path: string) =>
    path === "/api/lease/l1" ? new Promise(() => {}) : baseImpl(path),
  );
  renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={() => {}} onClosed={() => {}} />,
    { get, post: vi.fn() },
  );

  expect(await screen.findByText("Loading…")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Stop the clock" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Step 1 of 5/)).not.toBeInTheDocument();
});

/** Second-round review (4b): a failed lease read is the standard failure notice with a retry, never a silent step 0. */
test("a failed lease read shows the failure notice with a retry, not step 0", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  const baseImpl = get.getMockImplementation() as (path: string) => Promise<unknown>;
  let fail = true;
  get.mockImplementation((path: string) => {
    if (path === "/api/lease/l1" && fail) {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    return baseImpl(path);
  });
  renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={() => {}} onClosed={() => {}} />,
    { get, post: vi.fn() },
  );

  const failure = await screen.findByLabelText("Couldn't load this lease", {}, { timeout: 4000 });
  expect(failure).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Stop the clock" })).not.toBeInTheDocument();

  fail = false;
  await user.click(screen.getByRole("button", { name: /Try again/ }));
  expect(await screen.findByRole("button", { name: "Stop the clock" })).toBeInTheDocument();
});

/** Second-round review (4e): the deposit step opens with nothing chosen, so Next → Next → a third tap on the same spot cannot record a refund. */
test("the deposit step opens with no action chosen and Settle deposit disabled", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/lease/l1/deposit": {
      id: "d1",
      status: "held",
      heldMinor: "3000000",
      holdReleaseDate: null,
    } satisfies LeaseDepositResponse,
  });
  const post = vi
    .fn()
    .mockImplementation((path: string) =>
      path === "/api/lease/l1/close"
        ? Promise.resolve({ finalPeriod })
        : Promise.reject(new Error(`unexpected POST ${path}`)),
    );
  renderCloseLease(get, post);

  await stopTheClockAndOpenTheDeposit(user);
  expect(await screen.findByText("Rs 30,000")).toBeInTheDocument();

  for (const name of ["Refund", "Retain", "Hold"]) {
    expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  }
  expect(screen.getByRole("button", { name: "Settle deposit" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  expect(post).toHaveBeenCalledTimes(1); // the close only
});

/** Second-round review (4d, 4f): a resumed closure can be left, and a deposit marked finished but still holding money says so in words. */
test("a resumed closure has a way back, and a finished-status deposit with money still in it is not hidden", async () => {
  const user = userEvent.setup();
  const onBack = vi.fn();
  const get = baseGet({
    "/api/lease/l1": { ...lease, status: "closing", endDate: "2026-07-10" },
    "/api/lease/l1/deposit": {
      id: "d1",
      status: "retained",
      heldMinor: "1500000",
      holdReleaseDate: null,
    } satisfies LeaseDepositResponse,
  });
  renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={onBack} onClosed={() => {}} />,
    { get, post: vi.fn() },
  );

  expect(await screen.findByText("Step 2 of 5 · Closure summary")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(onBack).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(
    await screen.findByText(
      "This deposit is marked retained, but Rs 15,000 is still recorded in it and is not counted as money held. It needs correcting.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText("Nothing is left to settle on this deposit.")).not.toBeInTheDocument();
});

test("GAP-346: a closing date over a booked trip says what is in the way, and nothing is stopped", async () => {
  const user = userEvent.setup();
  const refusal =
    "This vehicle has a trip from 2026-07-10 to 2026-07-11 for Kamala Silva, so the rental was " +
    "not closed on 2026-07-15. Choose 2026-07-10 or earlier as the closing date, or cancel the " +
    "trip first";
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "VEHICLE_DOUBLE_BOOKED", refusal, "req-1"));
  renderCloseLease(baseGet(), post);

  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));

  expect(await screen.findByText(refusal)).toBeInTheDocument();
  // Still on the first step, with the date there to be changed.
  expect(screen.getByLabelText("Closing date")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeEnabled();
});

test.each([
  [1, "7000000", "Rs 70,000 of rent for the month after the closing date is no longer owed."],
  [3, "9300000", "Rs 93,000 of rent for the 3 months after the closing date is no longer owed."],
])(
  "GAP-310: rent already raised for %i later month(s) is said to be gone",
  async (periodCount, amountMinor, said) => {
    const user = userEvent.setup();
    const post = vi
      .fn()
      .mockResolvedValue({ finalPeriod, laterRentNotOwed: { periodCount, amountMinor } });
    renderCloseLease(baseGet(), post);
    await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
    expect(await screen.findByRole("status")).toHaveTextContent(said);
    expect(screen.getByText("Rs 9,000")).toBeVisible();
  },
);

test("GAP-310: money already paid, a deposit used and a loss are each said in their own line", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    finalPeriod,
    creditUsedMinor: "1500000",
    keptAsCreditMinor: "7000000",
    depositPutBackMinor: "2000000",
    laterRentWrittenOffMinor: "3000000",
    laterRentLostMinor: "1000000",
  });
  renderCloseLease(baseGet(), post);
  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
  const said = await screen.findByRole("status");
  expect([...said.children].map((line) => line.textContent)).toEqual([
    "Rs 15,000 already paid now covers what else they owed.",
    "Rs 70,000 already paid is not needed for this rent now. It is kept as the customer's credit, and goes towards whatever they are charged next.",
    "Rs 20,000 of a deposit had been used for rent no longer owed, and is held again.",
    "Rs 30,000 of rent for after the closing date was written off earlier. That was left as it is.",
    "Rs 10,000 of rent for after the closing date was a payment you took the loss on. That was left as it is.",
  ]);
});

test("GAP-310: an ordinary close says nothing about later months", async () => {
  const user = userEvent.setup();
  renderCloseLease(baseGet(), vi.fn().mockResolvedValue({ finalPeriod }));
  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
  expect(await screen.findByText("This final period")).toBeVisible();
  expect(screen.queryByText(/no longer owed/)).not.toBeInTheDocument();
});

test("GAP-354: a refused close stays on the form and is read out, in the server's words", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "PERIOD_CLOSED", "That accounting period is closed", "r"));
  renderCloseLease(baseGet(), post);
  await user.click(await screen.findByRole("button", { name: "Stop the clock" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("That accounting period is closed");
  expect(screen.getByRole("button", { name: "Stop the clock" })).toBeEnabled();
});

test("GAP-354: a refused deposit step and a refused close-out are read out and brought into view too", async () => {
  const seen = vi.fn();
  Element.prototype.scrollIntoView = seen;
  const user = userEvent.setup();
  let refuse = true;
  const post = vi.fn((path: string): unknown =>
    refuse
      ? Promise.reject(new ApiError(409, "PERIOD_CLOSED", `Refused: ${path}`, "r"))
      : Promise.resolve({ depositId: "d1", status: "refunded", heldMinor: "0" }),
  ) as ReturnType<typeof vi.fn>;
  const get = baseGet({
    "/api/lease/l1": { ...lease, status: "closing" },
    "/api/lease/l1/deposit": { id: "d1", status: "held", heldMinor: "5", holdReleaseDate: null },
  });
  renderCloseLease(get, post);
  await user.click(await screen.findByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(await screen.findByRole("button", { name: "Refund" }));
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("settle-deposit");
  expect(seen).toHaveBeenCalledTimes(1);

  refuse = false;
  await user.click(screen.getByRole("button", { name: "Settle deposit" }));
  refuse = true;
  await user.click(await screen.findByRole("button", { name: "Close out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("close-out");
  expect(seen).toHaveBeenCalledTimes(2);
});

/** GAP-280 (M-61) with GAP-310: what the close did is said to whoever is still there to read it. */
describe("a close saved with no connection", () => {
  const screenOf = <CloseLeaseScreen leaseId="l1" today={today} onBack={noop} onClosed={noop} />;
  const later = { finalPeriod, laterRentNotOwed: { periodCount: 1, amountMinor: "7000000" } };
  const WAITING = /^Your last entry is waiting for a connection/;

  async function stopTheClockOffline(post: ReturnType<typeof vi.fn>, get = baseGet()) {
    const user = userEvent.setup();
    const rendered = renderWithProviders(screenOf, { get, post });
    const readAgain = vi.spyOn(rendered.queryClient, "invalidateQueries");
    const stop = await screen.findByRole("button", { name: "Stop the clock" });
    onlineManager.setOnline(false);
    await user.click(stop);
    expect(await screen.findByText(WAITING)).toBeInTheDocument();
    expect(stop).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    return { user, get, readAgain, ...rendered };
  }
  const keysOf = (readAgain: { mock: { calls: unknown[][] } }) =>
    readAgain.mock.calls.map(([filters]) => (filters as { queryKey: unknown }).queryKey);
  const everythingItChanged = [["lease", "l1"], ["reports"], ["customer"]];

  test("still on the screen: once sent, the summary says what it did", async () => {
    const { readAgain } = await stopTheClockOffline(vi.fn().mockResolvedValue(later));
    onlineManager.setOnline(true);
    expect(await screen.findByText("Step 2 of 5 · Closure summary")).toBeInTheDocument();
    expect(screen.getByText(/^Rs 70,000 of rent for the month after/)).toBeInTheDocument();
    expect(screen.queryByText(WAITING)).not.toBeInTheDocument();
    expect(keysOf(readAgain)).toEqual(everythingItChanged);
  });

  test("after the screen was left: everything it changed is read again all the same", async () => {
    const post = vi.fn().mockResolvedValue(later);
    const { readAgain, rerender } = await stopTheClockOffline(post);
    rerender(<p>elsewhere</p>);
    onlineManager.setOnline(true);
    await waitFor(() => expect(keysOf(readAgain)).toEqual(everythingItChanged));
    expect(post).toHaveBeenCalledTimes(1);
  });

  test("opened again before it was sent: it goes on to the summary as the rental now is, with nothing of the last visit", async () => {
    let status: LeaseResponse["status"] = "active";
    const read = baseGet();
    const get = vi.fn((path: string): unknown =>
      path === "/api/lease/l1" ? Promise.resolve({ ...lease, status }) : read(path),
    );
    const post = vi.fn().mockImplementation(() => {
      status = "closing";
      return Promise.resolve(later);
    });
    const { rerender } = await stopTheClockOffline(post, get);
    rerender(<p>elsewhere</p>);
    rerender(screenOf);
    expect(await screen.findByText(WAITING)).toBeInTheDocument();

    onlineManager.setOnline(true);
    expect(await screen.findByText("Step 2 of 5 · Closure summary")).toBeInTheDocument();
    expect(await screen.findByText("Total unpaid")).toBeInTheDocument();
    expect(screen.queryByText("This final period")).not.toBeInTheDocument();
    expect(screen.queryByText(/no longer owed/)).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  test("refused once it is sent: the reason is read out and brought into view, each time", async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen;
    const refusal = new ApiError(409, "PERIOD_CLOSED", "That accounting period is closed", "r");
    // An answer takes a moment, and the last reason goes while it is awaited.
    const post = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(refusal), 20);
        }),
    );
    const { user } = await stopTheClockOffline(post);
    expect(seen).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    expect(await screen.findByRole("alert")).toHaveTextContent("That accounting period is closed");
    expect(seen.mock.contexts).toEqual([screen.getByRole("alert")]);

    await user.click(screen.getByRole("button", { name: "Stop the clock" }));
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("alert")).toHaveTextContent("That accounting period is closed");
  });

  test.each([
    [
      "refused",
      new ApiError(409, "PERIOD_CLOSED", "That accounting period is closed", "r"),
      "An earlier entry was not saved: That accounting period is closed",
    ],
    [
      "never answered",
      new NoAnswerError("lost"),
      /^About an earlier entry: .*may have been saved/i,
    ],
  ])("%s after the screen was left: told when it is opened again", async (_how, error, said) => {
    const post = vi.fn().mockRejectedValue(error);
    const { rerender } = await stopTheClockOffline(post);
    rerender(<p>elsewhere</p>);
    onlineManager.setOnline(true);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    rerender(screenOf);
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop the clock" })).toBeEnabled();
  });
});

test("GAP-280: a close-out sent after the screen was left takes nobody anywhere", async () => {
  const user = userEvent.setup();
  const onClosed = vi.fn();
  const post = vi.fn().mockResolvedValue({ ...lease, status: "closed" });
  const { rerender, queryClient } = renderWithProviders(
    <CloseLeaseScreen leaseId="l1" today={today} onBack={noop} onClosed={onClosed} />,
    { get: baseGet({ "/api/lease/l1": { ...lease, status: "closing" } }), post },
  );
  for (const step of ["Condition", "Deposit", "Close out"]) {
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText(new RegExp(`^Step . of 5 · ${step}$`));
  }
  onlineManager.setOnline(false);
  await user.click(screen.getByRole("button", { name: "Close out" }));
  rerender(<p>elsewhere</p>);
  expect(post).not.toHaveBeenCalled();

  onlineManager.setOnline(true);
  await waitFor(() =>
    expect(
      queryClient
        .getMutationCache()
        .getAll()
        .map(({ state }) => state.status),
    ).toEqual(["success"]),
  );
  expect(post.mock.calls).toEqual([["/api/lease/l1/close-out", {}]]);
  expect(onClosed).not.toHaveBeenCalled();
});
