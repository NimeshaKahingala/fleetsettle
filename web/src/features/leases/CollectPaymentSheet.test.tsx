import { asBusinessDate, parse, type Minor } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ReopenableSheet } from "../../test/ReopenableSheet.js";
import {
  expectHeldEntryKeptApart,
  expectNothingLeftToSave,
  expectOneKeyPerEntry,
  HELD_ENDINGS,
  reopenSheet,
  unansweredPost,
  UUID_RE,
} from "../../test/requestKey.js";
import { CollectPaymentSheet } from "./CollectPaymentSheet.js";

const today = asBusinessDate("2026-07-15");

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

const amountReceived = () => screen.getByRole("textbox", { name: "Amount received" });

/** Types the digits, if any, and leaves the pad through its Save. */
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

/** The sheet as a screen opens it, with a request the test answers itself. A payment that is saved settles the oldest due, as the screen's own reload would show. */
function renderCollect({
  owed = dues,
  ...props
}: { owed?: LeaseObligationRow[]; initialAmountMinor?: Minor } = {}) {
  const unanswered = unansweredPost();
  function Screen({
    children,
  }: {
    children: (owed: LeaseObligationRow[], settle: () => void) => React.ReactNode;
  }) {
    const [current, setCurrent] = useState(owed);
    return children(current, () => setCurrent(owed.slice(1)));
  }
  renderWithProviders(
    <Screen>
      {(current, settleOldest) => (
        <ReopenableSheet>
          {(open, setOpen) => (
            <CollectPaymentSheet
              open={open}
              onOpenChange={setOpen}
              customerId="c1"
              customerName="Acme Traders"
              dues={current}
              today={today}
              onCollected={settleOldest}
              {...props}
            />
          )}
        </ReopenableSheet>
      )}
    </Screen>,
    { post: unanswered.post },
  );
  return { user: userEvent.setup(), unanswered };
}

test("GAP-274: every try of one entry carries the key taken at the first tap", async () => {
  const { user, unanswered } = renderCollect();
  await typeAmount(user, "500000");
  await expectOneKeyPerEntry(user, "Confirm", unanswered);
});

test.each(HELD_ENDINGS)(
  "GAP-274: an entry held offline is sent as it was, apart from the next one (%s)",
  async (ending) => {
    const { user, unanswered } = renderCollect();
    const collected = { partyType: "customer", partyId: "c1" };

    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-07-14" } });
    await typeAmount(user, "500000");
    await expectHeldEntryKeptApart(user, "Confirm", unanswered, {
      ending,
      fillSecond: async () => {
        await reopenSheet();
        await typeAmount(user, "900");
      },
      // Back at the pad: empty once the first is saved, as typed if it failed.
      afterAnswer: async () => {
        await screen.findByText(ending === "saved" ? "Your last entry was saved." : "network");
        expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
        expect(amountReceived()).toHaveTextContent(ending === "saved" ? "Rs 0" : "Rs 9");
        await typeAmount(user, ending === "saved" ? "900" : "");
      },
      first: { ...collected, amountMinor: "500000", occurredOn: "2026-07-14" },
      second: { ...collected, amountMinor: "900", occurredOn: today },
    });
  },
);

test("GAP-274: a sheet opened again during a save does not offer the same entry twice", async () => {
  const { user, unanswered } = renderCollect();
  await typeAmount(user, "500000");
  await expectNothingLeftToSave(user, "Confirm", unanswered, {
    reopen: reopenSheet,
    expectEmpty: () => {
      expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
      expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    },
  });
});

const julyAndAugust: LeaseObligationRow[] = [
  { ...olderDue, dueOn: "2026-07-12", amountMinor: "700" },
  { ...newerDue, dueOn: "2026-08-12", amountMinor: "700" },
];

test.each([
  ["the next month is due too", julyAndAugust],
  ["nothing else is due", julyAndAugust.slice(0, 1)],
])(
  "GAP-274: a preview waiting for the last entry is taken away when it is saved (%s)",
  async (_name, owed) => {
    const { user, unanswered } = renderCollect({ owed });
    await typeAmount(user, "700");
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    await reopenSheet();
    await typeAmount(user, "700");
    expect(screen.getByRole("listitem")).toHaveTextContent("12 Jul");
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
    expect(screen.getByText("Your last entry is still being sent.")).toBeInTheDocument();

    unanswered.answer({ id: "first" });
    expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(unanswered.post).toHaveBeenCalledTimes(1);
  },
);

test("GAP-274: opened again from a due during a save, the sheet does not refill that due's amount", async () => {
  const { user, unanswered } = renderCollect({
    owed: julyAndAugust,
    initialAmountMinor: parse("700"),
  });
  expect(amountReceived()).toHaveTextContent(/^Rs 7$/);
  await typeAmount(user, "");
  await expectNothingLeftToSave(user, "Confirm", unanswered, {
    reopen: reopenSheet,
    expectEmpty: async () => {
      expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
      await typeAmount(user, "");
      expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    },
  });

  // With nothing unanswered, a due fills the amount in again.
  await reopenSheet();
  expect(amountReceived()).toHaveTextContent(/^Rs 7$/);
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
