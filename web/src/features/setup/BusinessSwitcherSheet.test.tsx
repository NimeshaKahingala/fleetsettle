import type { SessionMembership } from "@fleetsettle/shared/schemas";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NoAnswerError, type ApiClient } from "../../lib/api.js";
import { ApiProvider } from "../../lib/ApiContext.js";
import { getSelectedBusinessId, setSelectedBusinessId } from "../../lib/storage.js";
import { BusinessSwitcherSheet } from "./BusinessSwitcherSheet.js";

beforeEach(() => {
  localStorage.clear();
});

const BUSINESSES: SessionMembership[] = [
  { businessId: "b1", name: "First Fleet", role: "owner" },
  { businessId: "b2", name: "Second Fleet", role: "driver", driverId: "d1" },
];

function renderSheet(overrides: Partial<React.ComponentProps<typeof BusinessSwitcherSheet>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenChange = vi.fn();
  const post = vi.fn();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={{ post } as unknown as ApiClient}>
        <BusinessSwitcherSheet
          open
          onOpenChange={onOpenChange}
          businesses={BUSINESSES}
          {...overrides}
        />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { ...result, queryClient, onOpenChange, post };
}

test("lists every membership's name and role", () => {
  renderSheet();
  expect(screen.getByText("First Fleet")).toBeInTheDocument();
  expect(screen.getByText("Owner")).toBeInTheDocument();
  expect(screen.getByText("Second Fleet")).toBeInTheDocument();
  expect(screen.getByText("Driver")).toBeInTheDocument();
});

test("selecting a row persists the choice via setSelectedBusinessId", async () => {
  const user = userEvent.setup();
  renderSheet();

  await user.click(screen.getByText("Second Fleet"));

  expect(getSelectedBusinessId()).toBe("b2");
});

test("selecting a row closes the sheet", async () => {
  const user = userEvent.setup();
  const { onOpenChange } = renderSheet();

  await user.click(screen.getByText("First Fleet"));

  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("selecting a row calls the optional onSelected callback after clearing", async () => {
  const user = userEvent.setup();
  const onSelected = vi.fn();
  renderSheet({ onSelected });

  await user.click(screen.getByText("First Fleet"));

  expect(onSelected).toHaveBeenCalledTimes(1);
});

test("GAP-139: marks the current business, and only the current business", () => {
  renderSheet({ currentBusinessId: "b2" });

  const current = screen.getByRole("button", { name: /Second Fleet/ });
  const other = screen.getByRole("button", { name: /First Fleet/ });
  expect(current).toHaveAttribute("aria-current", "true");
  expect(other).not.toHaveAttribute("aria-current");
  expect(screen.getByText("Driver · Current")).toBeInTheDocument();
  expect(screen.queryByText("Owner · Current")).not.toBeInTheDocument();
});

test("GAP-139: no currentBusinessId (or one that matches nothing) marks nothing as current", () => {
  renderSheet({ currentBusinessId: "not-a-real-id" });

  expect(screen.getByRole("button", { name: /First Fleet/ })).not.toHaveAttribute("aria-current");
  expect(screen.getByRole("button", { name: /Second Fleet/ })).not.toHaveAttribute("aria-current");
});

test("GAP-149: in-shell hub can create a business and selects the new business before reload", async () => {
  const user = userEvent.setup();
  const onSelected = vi.fn();
  const { post, onOpenChange } = renderSheet({
    createBusiness: { pendingRequest: null },
    onSelected,
  });
  post.mockResolvedValue({
    kind: "created",
    id: "00000000-0000-4000-8000-000000000123",
    name: "Third Fleet",
    currencyCode: "LKR",
    timezone: "Asia/Colombo",
    accountingPeriodId: "00000000-0000-4000-8000-000000000456",
  });

  await user.click(screen.getByRole("button", { name: "Create a business" }));
  await user.type(screen.getByLabelText("Business name"), "Third Fleet");
  await user.click(screen.getByRole("button", { name: "Create business" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/business", {
      name: "Third Fleet",
      currencyCode: "LKR",
      timezone: "Asia/Colombo",
    }),
  );
  expect(getSelectedBusinessId()).toBe("00000000-0000-4000-8000-000000000123");
  expect(onSelected).toHaveBeenCalledOnce();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("GAP-157: in-shell hub can join a second business by invite code and selects it before reload", async () => {
  const user = userEvent.setup();
  const onSelected = vi.fn();
  const { post, onOpenChange } = renderSheet({
    createBusiness: { pendingRequest: null },
    onSelected,
  });
  post.mockResolvedValue({
    kind: "business_member",
    businessId: "00000000-0000-4000-8000-000000000789",
    role: "manager",
  });

  await user.click(screen.getByRole("button", { name: "Join a business" }));
  await user.type(screen.getByLabelText("Invite code"), "ABC123");
  await user.click(screen.getByRole("button", { name: "Join" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/invite/redeem", { code: "ABC123" }),
  );
  expect(getSelectedBusinessId()).toBe("00000000-0000-4000-8000-000000000789");
  expect(onSelected).toHaveBeenCalledOnce();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("GAP-157: a driver_link redemption clears the cache and closes without changing the selection", async () => {
  const user = userEvent.setup();
  const onSelected = vi.fn();
  const { post, onOpenChange } = renderSheet({
    createBusiness: { pendingRequest: null },
    onSelected,
  });
  post.mockResolvedValue({ kind: "driver_link", driverId: "00000000-0000-4000-8000-00000000ddd1" });

  await user.click(screen.getByRole("button", { name: "Join a business" }));
  await user.type(screen.getByLabelText("Invite code"), "DRV123");
  await user.click(screen.getByRole("button", { name: "Join" }));

  await vi.waitFor(() => expect(onSelected).toHaveBeenCalledOnce());
  expect(getSelectedBusinessId()).toBeNull();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("GAP-157: opening Join a business collapses an already-open Create a business, and vice versa", async () => {
  const user = userEvent.setup();
  renderSheet({ createBusiness: { pendingRequest: null } });

  await user.click(screen.getByRole("button", { name: "Create a business" }));
  expect(screen.getByLabelText("Business name")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Join a business" }));
  expect(screen.queryByLabelText("Business name")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Invite code")).toBeInTheDocument();
});

/**
 * Design doc open question 19 / implementation plan §5: the concrete,
 * named regression case. `PartnerDetailScreen.tsx:208,212,217,221` keys
 * four real-money queries on `userId` alone — `["partner", userId]`,
 * `["capital-contribution", userId]`, `["partner-payout", userId]`,
 * `["banking-event", userId]` — so a partner in two businesses would see
 * business A's figures rendered under business B's name unless switching
 * actually runs `queryClient.clear()`. This proves it does, for exactly
 * those four keys, not a hypothetical.
 */
test("selecting a different business clears PartnerDetailScreen's four userId-keyed caches — the design doc's named regression case", async () => {
  const user = userEvent.setup();
  const { queryClient } = renderSheet();

  const userId = "u1";
  queryClient.setQueryData(["partner", userId], { balanceMinor: "100000" });
  queryClient.setQueryData(["capital-contribution", userId], [{ id: "c1" }]);
  queryClient.setQueryData(["partner-payout", userId], [{ id: "p1" }]);
  queryClient.setQueryData(["banking-event", userId], [{ id: "e1" }]);
  // A sibling key from a different screen, to prove clear() is genuinely
  // total rather than this test accidentally only exercising four
  // hand-picked removals.
  queryClient.setQueryData(["vehicles"], [{ id: "v1" }]);

  await user.click(screen.getByText("Second Fleet"));

  expect(queryClient.getQueryData(["partner", userId])).toBeUndefined();
  expect(queryClient.getQueryData(["capital-contribution", userId])).toBeUndefined();
  expect(queryClient.getQueryData(["partner-payout", userId])).toBeUndefined();
  expect(queryClient.getQueryData(["banking-event", userId])).toBeUndefined();
  expect(queryClient.getQueryData(["vehicles"])).toBeUndefined();
});

test("dismissing the create form without submitting does not leave it open on reopen", async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const post = vi.fn();
  const onOpenChange = vi.fn();

  // Every real caller (router.tsx) mounts this sheet unconditionally and
  // drives visibility with `open`, so the component instance -- and its
  // `creating` state -- survives a close. `rerender` on the same instance is
  // what reproduces that, unlike a fresh `render` per case.
  const { rerender } = render(
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={{ post } as unknown as ApiClient}>
        <BusinessSwitcherSheet
          open
          onOpenChange={onOpenChange}
          businesses={BUSINESSES}
          createBusiness={{ pendingRequest: null }}
        />
      </ApiProvider>
    </QueryClientProvider>,
  );

  await user.click(screen.getByRole("button", { name: "Create a business" }));
  expect(screen.getByLabelText("Business name")).toBeInTheDocument();

  rerender(
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={{ post } as unknown as ApiClient}>
        <BusinessSwitcherSheet
          open={false}
          onOpenChange={onOpenChange}
          businesses={BUSINESSES}
          createBusiness={{ pendingRequest: null }}
        />
      </ApiProvider>
    </QueryClientProvider>,
  );

  rerender(
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={{ post } as unknown as ApiClient}>
        <BusinessSwitcherSheet
          open
          onOpenChange={onOpenChange}
          businesses={BUSINESSES}
          createBusiness={{ pendingRequest: null }}
        />
      </ApiProvider>
    </QueryClientProvider>,
  );

  expect(screen.queryByLabelText("Business name")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Create a business" })).toBeInTheDocument();
  expect(screen.getByText("First Fleet")).toBeInTheDocument();
});

describe("GAP-347: while an entry waits for a connection", () => {
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  const send = vi.fn(() => Promise.resolve(1));

  afterEach(() => {
    onlineManager.setOnline(true);
    send.mockClear();
  });

  function renderHolding(overrides: Partial<React.ComponentProps<typeof BusinessSwitcherSheet>>) {
    setSelectedBusinessId("b1");
    const onSelected = vi.fn();
    const rendered = renderSheet({ onSelected, currentBusinessId: "b1", ...overrides });
    onlineManager.setOnline(false);
    const cache = rendered.queryClient.getMutationCache();
    const hold = (kind: string) =>
      void cache
        .build(rendered.queryClient, {
          mutationKey: ["entry", kind],
          mutationFn: send,
          scope: { id: "entries" },
        })
        .execute(undefined);
    act(() => {
      hold("fuel");
      hold("advance");
    });
    return { ...rendered, onSelected };
  }

  test("another business is asked about first, and staying keeps the entries", async () => {
    const user = userEvent.setup();
    const { onSelected } = renderHolding({});
    await user.click(screen.getByText("Second Fleet"));

    const sheet = await screen.findByRole("dialog", { name: "Change business?" });
    expect(sheet).toHaveTextContent("2 entries are waiting for a connection:Fuel fillAdvance");
    expect(sheet).toHaveTextContent("Changing business discards them. They will not be recorded.");
    await user.click(screen.getByRole("button", { name: "Stay in this business" }));
    expect(getSelectedBusinessId()).toBe("b1");
    expect(onSelected).not.toHaveBeenCalled();
    act(() => onlineManager.setOnline(true));
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
  });

  test("changing discards them: nothing is sent, and nothing more is said", async () => {
    const user = userEvent.setup();
    const { onSelected } = renderHolding({});
    await user.click(screen.getByText("Second Fleet"));
    await user.click(await screen.findByRole("button", { name: "Change and discard 2 entries" }));
    expect(getSelectedBusinessId()).toBe("b2");
    expect(onSelected).toHaveBeenCalledTimes(1);
    act(() => onlineManager.setOnline(true));
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(localStorage.getItem("fleetsettle.lostEntries")).toBeNull();
  });

  test("the business already open: closes, with nothing asked and nothing discarded", async () => {
    const user = userEvent.setup();
    const { onSelected, onOpenChange, queryClient } = renderHolding({});
    await user.click(screen.getByText("First Fleet"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog", { name: "Change business?" })).toBeNull();
    expect(onSelected).not.toHaveBeenCalled();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(2);
  });

  test("an entry sent without an answer and waiting again is not said to be unrecorded", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderHolding({});
    const opening = {};
    const cache = queryClient.getMutationCache();
    cache.clear();
    const save = (mutationFn: () => Promise<unknown>) =>
      cache
        .build(queryClient, { mutationKey: ["entry", "fuel"], mutationFn, networkMode: "always" })
        .execute({ opening, sameEntry: true })
        .catch(() => undefined);
    await act(() => save(() => Promise.reject(new NoAnswerError(new Error("network")))));
    act(() => {
      void cache
        .build(queryClient, { mutationKey: ["entry", "fuel"], mutationFn: send })
        .execute({ opening, sameEntry: true });
    });
    await user.click(screen.getByText("Second Fleet"));
    const sheet = await screen.findByRole("dialog", { name: "Change business?" });
    expect(sheet).toHaveTextContent(
      "1 entry was sent, but the server didn't answer:Fuel fillIt is waiting to be tried again. Changing business discards that try, and leaves it unknown whether it was saved.",
    );
    expect(sheet).not.toHaveTextContent("will not be recorded");
    expect(screen.getByRole("button", { name: "Change" })).toBeInTheDocument();
  });

  test.each(["business_member", "driver_link"])(
    "somebody with one business (%s): staying keeps it chosen, and reads the new list",
    async (kind) => {
      const user = userEvent.setup();
      const { post, queryClient } = renderHolding({ createBusiness: { pendingRequest: null } });
      // With one business nothing is stored.
      localStorage.clear();
      const session = vi.fn(() => Promise.resolve({}));
      await queryClient.prefetchQuery({
        queryKey: ["session"],
        queryFn: session,
        networkMode: "always",
      });
      const stop = new QueryObserver(queryClient, {
        queryKey: ["session"],
        queryFn: session,
        networkMode: "always",
        staleTime: Infinity,
      }).subscribe(() => undefined);
      post.mockResolvedValue({ kind, businessId: "b9", driverId: "d1", role: "manager" });
      send.mockReturnValue(new Promise(() => undefined));
      act(() => onlineManager.setOnline(true));
      await user.click(screen.getByRole("button", { name: "Join a business" }));
      await user.type(screen.getByLabelText("Invite code"), "ABC123");
      await user.click(screen.getByRole("button", { name: "Join" }));
      if (kind === "business_member") {
        await user.click(await screen.findByRole("button", { name: "Stay in this business" }));
      }
      await vi.waitFor(() => expect(session).toHaveBeenCalledTimes(2));
      expect(getSelectedBusinessId()).toBe("b1");
      stop();
      send.mockReset().mockResolvedValue(1);
    },
  );

  test.each([
    ["business_member", "Change business?"],
    ["driver_link", null],
  ])("a %s invite redeemed: nothing is discarded unasked", async (kind, asks) => {
    const user = userEvent.setup();
    const { post, queryClient, onOpenChange, onSelected } = renderHolding({
      createBusiness: { pendingRequest: null },
    });
    post.mockResolvedValue({ kind, businessId: "b9", driverId: "d1", role: "manager" });
    await user.click(screen.getByRole("button", { name: "Join a business" }));
    await user.type(screen.getByLabelText("Invite code"), "ABC123");
    // The first entry is still waiting for its answer when the invite gets one.
    send.mockReturnValue(new Promise(() => undefined));
    act(() => onlineManager.setOnline(true));
    await user.click(screen.getByRole("button", { name: "Join" }));

    if (asks !== null) {
      expect(await screen.findByRole("dialog", { name: asks })).toHaveTextContent(
        "1 entry has been sent and not answered yet:Fuel fill",
      );
      await user.click(screen.getByRole("button", { name: "Stay in this business" }));
    }
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(getSelectedBusinessId()).toBe("b1");
    expect(onSelected).not.toHaveBeenCalled();
    expect(
      queryClient.getMutationCache().findAll({ mutationKey: ["entry"], status: "pending" }),
    ).toHaveLength(2);
    send.mockReset().mockResolvedValue(1);
  });
});
