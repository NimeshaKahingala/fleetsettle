import { asBusinessDate, parse } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { CollectPaymentSheet } from "./CollectPaymentSheet.js";

const today = asBusinessDate("2026-07-15");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const olderDue: LeaseObligationRow = {
  id: "o1",
  kind: "rent",
  dueOn: "2026-06-01",
  effectiveDueOn: "2026-06-01",
  amountMinor: "500000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
};

const newerDue: LeaseObligationRow = {
  id: "o2",
  kind: "rent",
  dueOn: "2026-07-01",
  effectiveDueOn: "2026-07-01",
  amountMinor: "300000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
};

const dues: LeaseObligationRow[] = [olderDue, newerDue];

async function typeAmount(user: ReturnType<typeof userEvent.setup>, digits: string) {
  for (const digit of digits) {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
}

test("allocates oldest-first before writing, and shows any remainder as held credit (§6.5)", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    id: "p1",
    amountMinor: "900000",
    occurredOn: today,
    allocations: [],
    unallocatedMinor: "100000",
  });
  const onOpenChange = vi.fn();
  const onCollected = vi.fn();
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={onOpenChange}
      customerId="c1"
      customerName="Acme Traders"
      dues={dues}
      today={today}
      onCollected={onCollected}
    />,
    { post },
  );

  // 900000 minor units — more than both dues (500000 + 300000) combined.
  await typeAmount(user, "900000");

  expect(screen.getByText(/Received/)).toHaveTextContent("Received Rs 9,000 from Acme Traders");
  const lineTexts = screen.getAllByRole("listitem").map((el) => el.textContent ?? "");
  expect(lineTexts).toHaveLength(2);
  expect(lineTexts[0]).toContain("Rs 5,000");
  expect(lineTexts[1]).toContain("Rs 3,000");
  expect(screen.getByText(/held as credit/)).toHaveTextContent("held as credit: Rs 1,000");

  await user.click(screen.getByRole("button", { name: "Confirm" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/payment", {
      partyType: "customer",
      partyId: "c1",
      amountMinor: "900000",
      occurredOn: today,
      // GAP-274/GAP-271: a client-generated idempotency key accompanies the write.
      requestKey: expect.stringMatching(UUID_RE) as string,
    }),
  );
  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(onCollected).toHaveBeenCalled();
});

// GAP-274/GAP-271: a retry of one collection (the first attempt was a lost
// reply, surfaced as an error) must carry the *same* key so the server records
// it once rather than twice.
test("a retry after a failed Confirm reuses the same request key", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({
    id: "p1",
    amountMinor: "500000",
    occurredOn: today,
    allocations: [],
    unallocatedMinor: "0",
  });
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={() => {}}
      customerId="c1"
      customerName="Acme Traders"
      dues={dues}
      today={today}
      onCollected={() => {}}
    />,
    { post },
  );

  await typeAmount(user, "500000");
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  // The button re-enables after the error, so the manager taps Confirm again.
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));

  const firstKey = (post.mock.calls[0]?.[1] as { requestKey: string }).requestKey;
  const secondKey = (post.mock.calls[1]?.[1] as { requestKey: string }).requestKey;
  expect(firstKey).toMatch(UUID_RE);
  expect(secondKey).toBe(firstKey);
});

test("GAP-274: a collection after reopening the sheet carries a new key", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockRejectedValue(new Error("network"));
  function Harness() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen((o) => !o)}>
          toggle
        </button>
        <CollectPaymentSheet
          open={open}
          onOpenChange={setOpen}
          customerId="c1"
          customerName="Acme Traders"
          dues={dues}
          today={today}
          onCollected={() => {}}
        />
      </>
    );
  }
  renderWithProviders(<Harness />, { post });
  const toggle = screen.getByText("toggle");

  await typeAmount(user, "500000");
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  // `fireEvent`: the open sheet covers the rest of the page to a real pointer.
  fireEvent.click(toggle);
  await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull());
  fireEvent.click(toggle);
  await typeAmount(user, "500000");
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));

  const [first, second] = post.mock.calls.map((c) => (c[1] as { requestKey: string }).requestKey);
  expect(first).toMatch(UUID_RE);
  expect(second).toMatch(UUID_RE);
  expect(second).not.toBe(first);
});

test("Confirm is disabled while the collection write is in flight", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockImplementation(() => new Promise(() => {}));
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={() => {}}
      customerId="c1"
      customerName="Acme Traders"
      dues={dues}
      today={today}
      onCollected={() => {}}
    />,
    { post },
  );

  await typeAmount(user, "500000");
  await user.click(screen.getByRole("button", { name: "Confirm" }));

  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled());
  expect(post).toHaveBeenCalledTimes(1);
});

test("a due already settled or waived is skipped by the client-side preview", async () => {
  const user = userEvent.setup();
  const mixedDues: LeaseObligationRow[] = [
    { ...olderDue, status: "paid", settledMinor: "500000" },
    newerDue,
  ];
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={() => {}}
      customerId="c1"
      customerName="Acme Traders"
      dues={mixedDues}
      today={today}
      onCollected={() => {}}
    />,
    { post: vi.fn() },
  );

  await typeAmount(user, "300000");

  const lineTexts = screen.getAllByRole("listitem").map((el) => el.textContent ?? "");
  expect(lineTexts).toHaveLength(1);
  expect(lineTexts[0]).toContain("Rs 3,000");
  expect(screen.getByText(/nothing left/)).toBeInTheDocument();
});

test("change allocation returns to the amount step without losing what was typed", async () => {
  const user = userEvent.setup();
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={() => {}}
      customerId="c1"
      customerName="Acme Traders"
      dues={dues}
      today={today}
      onCollected={() => {}}
    />,
    { post: vi.fn() },
  );

  await typeAmount(user, "500000");
  await user.click(screen.getByRole("button", { name: "Change allocation" }));

  expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 5,000");
});

test("a due tapped directly pre-fills its own outstanding amount", () => {
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={() => {}}
      customerId="c1"
      customerName="Acme Traders"
      dues={dues}
      today={today}
      initialAmountMinor={parse("300000")}
      onCollected={() => {}}
    />,
    { post: vi.fn() },
  );

  expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 3,000");
});
