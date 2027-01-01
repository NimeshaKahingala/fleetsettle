import { asBusinessDate } from "@fleetsettle/shared";
import type {
  BusinessMemberResponse,
  CustomerResponse,
  DriverResponse,
  OpeningBalanceBatchResponse,
  VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { noteLostEntries } from "../../lib/heldEntries.js";
import { businessIdToSend } from "../../lib/savedUnder.js";
import { setSelectedBusinessId } from "../../lib/storage.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { OpeningBalanceScreen } from "./OpeningBalanceScreen.js";

const today = asBusinessDate("2026-08-08");

const driver: DriverResponse = {
  id: "d1",
  name: "Sunil Perera",
  mobile: "0771234567",
  driverDayFeeMinor: "300000",
  driverTripFeeMinor: "500000",
  licenceExpiry: null,
};
const customer: CustomerResponse = {
  id: "c1",
  customerType: "person",
  name: "Perera Tours",
  nic: null,
  registrationNo: null,
  contactPerson: null,
  mobile: null,
  address: null,
};
const member: BusinessMemberResponse = {
  id: "bm1",
  userId: "u1",
  displayName: "Nimal",
  role: "owner",
};
const vehicle: VehicleResponse = {
  id: "v1",
  registration: "CAB-1234",
  vehicleType: "Bus",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "B",
};

function baseGet(overrides: Record<string, unknown> = {}) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path]);
    if (path === "/api/opening-balance") {
      return Promise.reject(new ApiError(404, "NOT_FOUND", "no batch yet", "req-1"));
    }
    if (path === "/api/driver") return Promise.resolve([driver]);
    if (path === "/api/customer") return Promise.resolve([customer]);
    if (path === "/api/business-member") return Promise.resolve([member]);
    if (path === "/api/vehicle") return Promise.resolve([vehicle]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  return get;
}

async function enterAmount(user: ReturnType<typeof userEvent.setup>, digits: string) {
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  for (const digit of digits) {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
}

test("GAP-110/GAP-199: Confirm and go live is Screen's own primary action (a sibling below the scroll region), Save as draft is ordinary in-content", async () => {
  const get = baseGet();
  const { container } = renderWithProviders(
    <OpeningBalanceScreen today={today} onBack={() => {}} />,
    { get },
  );

  const confirmButton = await screen.findByRole("button", { name: "Confirm and go live" });
  const saveButton = screen.getByRole("button", { name: "Save as draft" });
  const scrollRegion = container.querySelector(".overflow-y-auto");

  // Screen's own primary-action row (Screen.test.tsx pins this structurally):
  // only the terminal action (F-0.2 step 6) gets it. Two competing
  // in-content/primary actions is what put "Confirm and go live" below the
  // viewport at 360x640 (GAP-110) — this pins there being exactly one, and
  // that it's genuinely outside the scroll region (GAP-199), not just
  // carrying a class name that happened to fix the original shape of the bug.
  expect(scrollRegion?.contains(confirmButton)).toBe(false);
  expect(scrollRegion?.contains(saveButton)).toBe(true);
});

test("saves with just a go-live date and no entries at all (U-2)", async () => {
  const user = userEvent.setup();
  const put = vi.fn().mockResolvedValue({
    id: "b1",
    goLiveDate: today,
    status: "draft",
    committedAt: null,
    entries: [],
  } satisfies OpeningBalanceBatchResponse);
  const get = baseGet();
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get, put });

  await screen.findByText("Nothing entered yet.");
  await user.click(screen.getByRole("button", { name: "Save as draft" }));

  await waitFor(() =>
    expect(put).toHaveBeenCalledWith("/api/opening-balance", { goLiveDate: today, entries: [] }),
  );
});

test("adding a customer-due entry shows it in the list, and Save sends the full shape", async () => {
  const user = userEvent.setup();
  const put = vi.fn().mockResolvedValue({
    id: "b1",
    goLiveDate: today,
    status: "draft",
    committedAt: null,
    entries: [],
  } satisfies OpeningBalanceBatchResponse);
  const get = baseGet();
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get, put });

  await user.click(await screen.findByRole("button", { name: "Add a starting figure" }));
  await user.click(await screen.findByText("A customer owes us"));
  await user.click(screen.getByRole("button", { name: "Choose customer" }));
  await user.click(await screen.findByText("Perera Tours"));
  await enterAmount(user, "50000");
  await user.click(screen.getByRole("button", { name: "Add to the list" }));

  expect(await screen.findByText("A customer owes us")).toBeInTheDocument();
  expect(screen.getByText("Perera Tours")).toBeInTheDocument();
  expect(screen.getByText("Rs 500")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Save as draft" }));

  await waitFor(() =>
    expect(put).toHaveBeenCalledWith("/api/opening-balance", {
      goLiveDate: today,
      entries: [{ kind: "customer_due", amountMinor: "50000", partyCustomerId: "c1" }],
    }),
  );
});

test("removing an entry takes it back out of both the list and the next save", async () => {
  const user = userEvent.setup();
  const get = baseGet();
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get });

  await user.click(await screen.findByRole("button", { name: "Add a starting figure" }));
  await user.click(await screen.findByText("We owe a driver"));
  await user.click(screen.getByRole("button", { name: "Choose driver" }));
  await user.click(await screen.findByText("Sunil Perera"));
  await enterAmount(user, "20000");
  await user.click(screen.getByRole("button", { name: "Add to the list" }));

  expect(await screen.findByText("We owe a driver")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Remove Sunil Perera" }));

  expect(screen.queryByText("We owe a driver")).not.toBeInTheDocument();
  expect(screen.getByText("Nothing entered yet.")).toBeInTheDocument();
});

test("GAP-200: the Remove button never shrinks below its 44px target, even beside a long party label", async () => {
  const user = userEvent.setup();
  const longNamedDriver: DriverResponse = { ...driver, id: "d2", name: "QA2 Driver 0808155856" };
  const get = baseGet({ "/api/driver": [longNamedDriver] });
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get });

  await user.click(await screen.findByRole("button", { name: "Add a starting figure" }));
  await user.click(await screen.findByText("We owe a driver"));
  await user.click(screen.getByRole("button", { name: "Choose driver" }));
  await user.click(await screen.findByText("QA2 Driver 0808155856"));
  await enterAmount(user, "20000");
  await user.click(screen.getByRole("button", { name: "Add to the list" }));

  // JSDOM has no real layout, so this can't measure pixels the way the live
  // finding did (35×44 at 360px) — it asserts the CSS mechanism responsible:
  // `shrink-0` on the button itself, so no sibling's length can compress it
  // below its intended size regardless of viewport width.
  const removeButton = await screen.findByRole("button", {
    name: "Remove QA2 Driver 0808155856",
  });
  expect(removeButton.className).toContain("shrink-0");
});

test("Confirm and go live saves then commits, in order", async () => {
  const user = userEvent.setup();
  const draft: OpeningBalanceBatchResponse = {
    id: "b1",
    goLiveDate: today,
    status: "draft",
    committedAt: null,
    entries: [],
  };
  const committed: OpeningBalanceBatchResponse = { ...draft, status: "committed" };
  const put = vi.fn().mockResolvedValue(draft);
  const post = vi.fn().mockResolvedValue(committed);
  const get = baseGet();
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get, put, post });

  await user.click(await screen.findByRole("button", { name: "Confirm and go live" }));
  await user.click(await screen.findByRole("button", { name: "Confirm and go live" }));

  await waitFor(() => expect(post).toHaveBeenCalledWith("/api/opening-balance/commit", {}));
  const putOrder = put.mock.invocationCallOrder[0];
  const postOrder = post.mock.invocationCallOrder[0];
  expect(putOrder).toBeLessThan(postOrder as number);
});

test("GAP-364 (b): held offline, the list and the going live both go to the business they were saved under", async () => {
  const user = userEvent.setup();
  const sentTo: [string, string | null][] = [];
  const saved: OpeningBalanceBatchResponse = {
    id: "ob1",
    goLiveDate: today,
    status: "draft",
    committedAt: null,
    entries: [],
  };
  const send = vi.fn((path: string) => {
    sentTo.push([path, businessIdToSend()]);
    return Promise.resolve(saved as never);
  });
  setSelectedBusinessId("b1");
  try {
    renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, {
      get: baseGet(),
      put: send,
      post: send,
    });
    await screen.findByText("Nothing entered yet.");
    onlineManager.setOnline(false);
    await user.click(await screen.findByRole("button", { name: "Confirm and go live" }));
    await user.click(await screen.findByRole("button", { name: "Confirm and go live" }));
    // Another tab changes business.
    setSelectedBusinessId("b2");
    act(() => onlineManager.setOnline(true));
    await waitFor(() =>
      expect(sentTo).toEqual([
        ["/api/opening-balance", "b1"],
        ["/api/opening-balance/commit", "b1"],
      ]),
    );
  } finally {
    onlineManager.setOnline(true);
    localStorage.clear();
  }
});

test("loads an existing draft batch and resolves party names for display", async () => {
  const get = baseGet({
    "/api/opening-balance": {
      id: "b1",
      goLiveDate: "2026-08-01",
      status: "draft",
      committedAt: null,
      entries: [
        {
          id: "e1",
          kind: "driver_arrears",
          partyDriverId: "d1",
          amountMinor: "120000",
          vehicleId: null,
          originalDueDate: null,
        },
      ],
    } satisfies OpeningBalanceBatchResponse,
  });
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get });

  expect(await screen.findByText("A driver owes us")).toBeInTheDocument();
  expect(screen.getByText("Sunil Perera")).toBeInTheDocument();
  expect(screen.getByText("Rs 1,200")).toBeInTheDocument();
});

test("GAP-101: a saved batch with real entries that fails to hydrate blocks Save and Confirm, rather than risking a silent overwrite on the next full-replace write", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/opening-balance") {
      return Promise.resolve({
        id: "b1",
        goLiveDate: "2026-08-01",
        status: "draft",
        committedAt: null,
        entries: [
          {
            id: "e1",
            kind: "driver_arrears",
            partyDriverId: "d1",
            amountMinor: "120000",
            vehicleId: null,
            originalDueDate: null,
          },
        ],
      } satisfies OpeningBalanceBatchResponse);
    }
    if (path === "/api/driver") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/customer") return Promise.resolve([customer]);
    if (path === "/api/business-member") return Promise.resolve([member]);
    if (path === "/api/vehicle") return Promise.resolve([vehicle]);
    return Promise.reject(new Error(`unexpected GET ${path}`));
  });
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get });

  expect(await screen.findByText(/Couldn't load what you already saved/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save as draft" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Confirm and go live" })).toBeDisabled();
});

test("GAP-321: a saved list that cannot be read again holds Save and Confirm, and what was entered stays", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/opening-balance": {
      id: "b1",
      goLiveDate: "2026-08-01",
      status: "draft",
      committedAt: null,
      entries: [
        {
          id: "e1",
          kind: "driver_arrears",
          partyDriverId: "d1",
          amountMinor: "120000",
          vehicleId: null,
          originalDueDate: null,
        },
      ],
    } satisfies OpeningBalanceBatchResponse,
  });
  const { queryClient } = renderWithProviders(
    <OpeningBalanceScreen today={today} onBack={() => {}} />,
    { get },
  );
  await screen.findByText("Sunil Perera");
  const save = screen.getByRole("button", { name: "Save as draft" });
  expect(save).toBeEnabled();
  get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await act(() => queryClient.refetchQueries({ queryKey: ["opening-balance"] }));
  await waitFor(() => expect(save).toBeDisabled());
  expect(screen.getByRole("button", { name: "Confirm and go live" })).toBeDisabled();
  expect(screen.getByText("Sunil Perera")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(save).toBeEnabled());
});

test("GAP-101: the driver list failing inside 'Add a starting figure' shows a failure notice in place of an empty picker", async () => {
  const user = userEvent.setup();
  const get = baseGet({
    "/api/driver": Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1")),
  });
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get });

  await user.click(await screen.findByRole("button", { name: "Add a starting figure" }));
  await user.click(await screen.findByText("We owe a driver"));

  expect(
    await screen.findByText("Something went wrong loading the driver list."),
  ).toBeInTheDocument();
  // Nothing was saved to lose (no batch existed) — this is a picker-level
  // failure, not a write-blocking one, so the banner from the other test
  // must not appear here.
  expect(screen.queryByText(/Couldn't load what you already saved/)).not.toBeInTheDocument();
});

test("a closed first period shows the lock explanation, not a raw error", async () => {
  const user = userEvent.setup();
  const put = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "OPENING_BALANCE_LOCKED", "locked", "req-2"));
  const get = baseGet();
  renderWithProviders(<OpeningBalanceScreen today={today} onBack={() => {}} />, { get, put });

  await screen.findByText("Nothing entered yet.");
  await user.click(screen.getByRole("button", { name: "Save as draft" }));

  expect(
    await screen.findByText(/The first accounting period has already closed/),
  ).toBeInTheDocument();
});

test("GAP-347: saved, then a longer list saved with no connection: the page gone, the later list is not recorded", async () => {
  const user = userEvent.setup();
  const put = vi.fn().mockResolvedValue({
    id: "b1",
    goLiveDate: today,
    status: "draft",
    committedAt: null,
    entries: [],
  } satisfies OpeningBalanceBatchResponse);
  const { queryClient } = renderWithProviders(
    <OpeningBalanceScreen today={today} onBack={() => {}} />,
    { get: baseGet(), put },
  );
  const saveDraft = () => screen.getByRole("button", { name: "Save as draft" });
  try {
    await screen.findByText("Nothing entered yet.");
    await user.click(saveDraft());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(saveDraft()).toBeEnabled());

    onlineManager.setOnline(false);
    await user.click(screen.getByRole("button", { name: "Add a starting figure" }));
    await user.click(await screen.findByText("A customer owes us"));
    await user.click(screen.getByRole("button", { name: "Choose customer" }));
    await user.click(await screen.findByText("Perera Tours"));
    await enterAmount(user, "5");
    await user.click(screen.getByRole("button", { name: "Add to the list" }));
    await user.click(saveDraft());
    noteLostEntries(queryClient, false);
    expect(put).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("fleetsettle.lostEntries") ?? "null")).toEqual([
      expect.objectContaining({ notSaved: ["opening-balance"], inDoubt: [] }),
    ]);
  } finally {
    onlineManager.setOnline(true);
    localStorage.clear();
  }
});

test("GAP-347: a draft refused by a lapsed sign-in, then the list saved by going live: nothing was lost", async () => {
  const user = userEvent.setup();
  const signedOut = new ApiError(401, "INVALID_TOKEN", "Invalid token", "req-1");
  const saved: OpeningBalanceBatchResponse = {
    id: "b1",
    goLiveDate: today,
    status: "committed",
    committedAt: null,
    entries: [],
  };
  const put = vi.fn().mockRejectedValueOnce(signedOut).mockResolvedValue(saved);
  const { queryClient } = renderWithProviders(
    <OpeningBalanceScreen today={today} onBack={() => {}} />,
    { get: baseGet(), put, post: vi.fn().mockResolvedValue(saved) },
  );
  /** What the next sign-in would be told. */
  const noted = () => {
    noteLostEntries(queryClient, false);
    const stored = JSON.parse(localStorage.getItem("fleetsettle.lostEntries") ?? "null") as unknown;
    localStorage.clear();
    return stored;
  };
  try {
    await screen.findByText("Nothing entered yet.");
    queryClient
      .getQueryCache()
      .build(queryClient, { queryKey: ["something-read"] })
      .setState({ status: "error", error: signedOut });
    await user.click(screen.getByRole("button", { name: "Save as draft" }));
    await screen.findByText("Invalid token");
    expect(noted()).toEqual([expect.objectContaining({ notSaved: ["opening-balance"] })]);

    // Another button, but the same list: what it saved took the draft's place.
    await user.click(screen.getByRole("button", { name: "Confirm and go live" }));
    await user.click(await screen.findByRole("button", { name: "Confirm and go live" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(noted()).toBeNull();
  } finally {
    localStorage.clear();
  }
});
