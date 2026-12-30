import { asBusinessDate } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

/** The one read this sheet makes. */
const owing = (rows: LeaseObligationRow[]) => vi.fn().mockResolvedValue(rows);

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
      today={today}
      onCollected={onCollected}
    />,
    { get: owing(dues), post },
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

/**
 * The sheet as a screen opens it, over a server that answers when the test
 * says. A payment settles the oldest due. `holdDues` keeps every later read of
 * the dues waiting, so a test can act inside the reload.
 */
function renderCollect({
  owed = dues,
  ...props
}: { owed?: LeaseObligationRow[]; initialDueId?: string } = {}) {
  const unanswered = unansweredPost();
  let current = owed;
  let held: (() => void)[] | null = null;
  const get = vi.fn(async () => {
    if (held !== null) await new Promise<void>((resolve) => held?.push(resolve));
    return current;
  });
  const { queryClient } = renderWithProviders(
    <ReopenableSheet>
      {(open, setOpen) => (
        <CollectPaymentSheet
          open={open}
          onOpenChange={setOpen}
          customerId="c1"
          customerName="Acme Traders"
          today={today}
          onCollected={() => {}}
          {...props}
        />
      )}
    </ReopenableSheet>,
    { get: get as never, post: unanswered.post },
  );
  return {
    user: userEvent.setup(),
    queryClient,
    get,
    unanswered: {
      ...unanswered,
      answer: (value: unknown) => {
        current = current.slice(1);
        unanswered.answer(value);
      },
    },
    setOwed: (rows: LeaseObligationRow[]) => {
      current = rows;
    },
    holdDues: () => {
      held = [];
    },
    releaseDues: () => {
      const waiting = held ?? [];
      held = null;
      for (const resolve of waiting) resolve();
    },
  };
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
    initialDueId: "o1",
  });
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 7$/));
  await typeAmount(user, "");
  await expectNothingLeftToSave(user, "Confirm", unanswered, {
    reopen: reopenSheet,
    expectEmpty: async () => {
      expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
      await typeAmount(user, "");
      expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    },
  });

  // The due is paid now, so opening it again has nothing to fill in.
  await reopenSheet();
  expect(await screen.findByText(/What is owed has changed/)).toBeInTheDocument();
  expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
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
      today={today}
      onCollected={() => {}}
    />,
    { get: owing(mixedDues), post: vi.fn() },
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
      today={today}
      onCollected={() => {}}
    />,
    { get: owing(dues), post: vi.fn() },
  );

  await typeAmount(user, "500000");
  await user.click(screen.getByRole("button", { name: "Change allocation" }));

  expect(screen.getByRole("textbox", { name: "Amount received" })).toHaveTextContent("Rs 5,000");
});

test("a due tapped directly pre-fills its own outstanding amount", async () => {
  renderWithProviders(
    <CollectPaymentSheet
      open
      onOpenChange={() => {}}
      customerId="c1"
      customerName="Acme Traders"
      today={today}
      initialDueId="o2"
      onCollected={() => {}}
    />,
    { get: owing(dues), post: vi.fn() },
  );

  await waitFor(() => expect(amountReceived()).toHaveTextContent("Rs 3,000"));
});

const confirm = () => screen.getByRole("button", { name: "Confirm" });

test.each([
  ["reopened while the save is unanswered", true],
  ["reopened after the sheet closed itself", false],
])(
  "GAP-290: a due just collected cannot be collected again before the dues reload (%s)",
  async (_name, beforeAnswer) => {
    const { user, unanswered, holdDues, releaseDues } = renderCollect({
      owed: julyAndAugust,
      initialDueId: "o1",
    });
    await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 7$/));
    await typeAmount(user, "");
    await waitFor(() => expect(confirm()).toBeEnabled());
    holdDues();
    await user.click(confirm());
    if (beforeAnswer) {
      await reopenSheet();
      unanswered.answer({ id: "first" });
    } else {
      unanswered.answer({ id: "first" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(screen.getByText("toggle"));
      await screen.findByRole("dialog");
    }

    // The July due is still in the old list: not filled in, and it says why.
    expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
    expect(amountReceived()).toHaveTextContent(/^Rs 0$/);

    releaseDues();
    await waitFor(() => expect(screen.getByRole("button", { name: "7" })).toBeEnabled());
    expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(unanswered.post).toHaveBeenCalledTimes(1);
  },
);

test("GAP-290: a preview made before the dues reload waits, then goes back when they change", async () => {
  const { user, unanswered, holdDues, releaseDues } = renderCollect({ owed: julyAndAugust });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());
  holdDues();
  await user.click(confirm());
  unanswered.answer({ id: "first" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByText("toggle"));
  await screen.findByRole("dialog");

  await typeAmount(user, "700");
  expect(screen.getByRole("listitem")).toHaveTextContent("12 Jul");
  expect(confirm()).toBeDisabled();
  expect(screen.getByText("Checking what is owed…")).toBeInTheDocument();
  await user.click(confirm());

  releaseDues();
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 0$/));
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  expect(screen.getByText("Your last entry was saved.")).toBeInTheDocument();
  expect(unanswered.post).toHaveBeenCalledTimes(1);
});

test("GAP-290: a preview whose dues change for another reason goes back and keeps the amount", async () => {
  const { user, queryClient, setOwed, unanswered } = renderCollect({ owed: julyAndAugust });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());

  // The same dues read again change nothing.
  await queryClient.invalidateQueries({ queryKey: ["customer", "c1", "obligation"] });
  await waitFor(() => expect(confirm()).toBeEnabled());

  setOwed(julyAndAugust.slice(1));
  await queryClient.invalidateQueries({ queryKey: ["customer", "c1", "obligation"] });
  expect(await screen.findByText(/What is owed has changed/)).toBeInTheDocument();
  expect(amountReceived()).toHaveTextContent(/^Rs 7$/);
  expect(unanswered.post).not.toHaveBeenCalled();
});

test("GAP-290: when the dues cannot be read, Confirm waits and the read can be tried again", async () => {
  const { user, get, queryClient } = renderCollect({ owed: julyAndAugust });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());
  get.mockRejectedValueOnce(new Error("network"));
  await queryClient.invalidateQueries({ queryKey: ["customer", "c1", "obligation"] });
  await screen.findByRole("alert");
  expect(confirm()).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(confirm()).toBeEnabled());
});

/** Rs 700 of rent with Rs 400 written off, then Rs 700 in full: the payment is Rs 500. */
const reduced = (part: Partial<LeaseObligationRow>): LeaseObligationRow[] => [
  { ...olderDue, amountMinor: "70000", status: "part_paid", ...part },
  { ...newerDue, amountMinor: "70000", kind: "trip_fare" },
];

test.each([
  ["written off", { writtenOffMinor: "40000" }],
  ["waived", { waivedMinor: "40000" }],
  ["paid", { settledMinor: "40000" }],
])("GAP-263: the preview takes off what was already %s", async (_name, part) => {
  const { user } = renderCollect({ owed: reduced(part) });
  await typeAmount(user, "50000");
  await screen.findAllByRole("listitem");
  const lines = screen.getAllByRole("listitem").map((el) => el.textContent);
  expect(lines).toEqual(["Rent · 1 JunRs 300settled", "Trip fare · 1 JulRs 200part paid"]);
  expect(screen.getByText(/nothing left/)).toBeInTheDocument();
});

test("GAP-263: past a part-written-off due, the rest is held as credit", async () => {
  const { user } = renderCollect({ owed: reduced({ writtenOffMinor: "40000" }).slice(0, 1) });
  await typeAmount(user, "50000");
  expect(await screen.findByText(/held as credit/)).toHaveTextContent("held as credit: Rs 200");
});

test("GAP-263: a due is filled in from the latest read, less its written-off part", async () => {
  renderCollect({ owed: reduced({ writtenOffMinor: "40000" }), initialDueId: "o1" });
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 300$/));
});

test("GAP-263: a due that changed while the sheet was closed is filled in as it is now", async () => {
  const { setOwed } = renderCollect({ owed: reduced({}), initialDueId: "o1" });
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 700$/));
  setOwed(reduced({ writtenOffMinor: "40000" }));
  await reopenSheet();
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 300$/));
});
