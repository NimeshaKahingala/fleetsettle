import { asBusinessDate } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { byKey } from "../../test/byKey.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ReopenableSheet } from "../../test/ReopenableSheet.js";
import {
  expectHeldEntryKeptApart,
  expectNoDoubtLeft,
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
    allocations: dues.map(({ id, kind, dueOn, amountMinor }) => ({
      obligationId: id,
      kind,
      dueOn,
      amountMinor,
      status: "paid",
    })),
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

  await byKey(user).click(screen.getByRole("button", { name: "Confirm" }));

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
  await expectOneKeyPerEntry(byKey(user), "Confirm", unanswered);
});

// Not "still waiting": Confirm waits for the earlier payment, which decides
// what this one settles (M-57, M-61).
test.each(HELD_ENDINGS.filter((ending) => ending !== "still waiting"))(
  "GAP-274: an entry held offline is sent as it was, apart from the next one (%s)",
  async (ending) => {
    const { user, unanswered } = renderCollect();
    const collected = { partyType: "customer", partyId: "c1" };

    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-07-14" } });
    await typeAmount(user, "500000");
    await expectHeldEntryKeptApart(byKey(user), "Confirm", unanswered, {
      ending,
      fillSecond: async () => {
        await reopenSheet();
        await typeAmount(user, "900");
      },
      // Back at the pad: empty once the first is saved, as typed if it failed.
      afterAnswer: async () => {
        await screen.findByText(
          ending === "saved" ? "Your last entry was saved." : /not saved: network/,
        );
        expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
        expect(amountReceived()).toHaveTextContent(ending === "saved" ? "Rs 0" : "Rs 9");
        await typeAmount(user, ending === "saved" ? "900" : "");
      },
      first: { ...collected, amountMinor: "500000", occurredOn: "2026-07-14" },
      second: { ...collected, amountMinor: "900", occurredOn: today },
    });
  },
);

test("GAP-280: tried again after no answer and saved, it leaves no doubt behind", async () => {
  const { user, unanswered } = renderCollect();
  await typeAmount(user, "500000");
  await expectNoDoubtLeft(byKey(user), "Confirm", unanswered);
});

test("GAP-274: a sheet opened again during a save does not offer the same entry twice", async () => {
  const { user, unanswered } = renderCollect();
  await typeAmount(user, "500000");
  await expectNothingLeftToSave(byKey(user), "Confirm", unanswered, {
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
    await byKey(user).click(screen.getByRole("button", { name: "Confirm" }));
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
  await expectNothingLeftToSave(byKey(user), "Confirm", unanswered, {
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
  await byKey(user).click(screen.getByRole("button", { name: "Change allocation" }));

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

/** A write from another sheet on the same screen, saved. */
const saveElsewhere = (queryClient: QueryClient) =>
  act(() =>
    queryClient
      .getMutationCache()
      .build(queryClient, { mutationFn: () => Promise.resolve("saved") })
      .execute(undefined),
  );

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
    await byKey(user).click(confirm());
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
  await byKey(user).click(confirm());
  unanswered.answer({ id: "first" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByText("toggle"));
  await screen.findByRole("dialog");

  await typeAmount(user, "700");
  // No list from before the payment is shown, not even to look at.
  expect(screen.getByText("Checking what is owed…")).toBeInTheDocument();
  expect(screen.queryByRole("listitem")).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();

  releaseDues();
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 0$/));
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  expect(screen.getByText("Your last entry was saved.")).toBeInTheDocument();
  expect(unanswered.post).toHaveBeenCalledTimes(1);
});

test("GAP-290: a preview whose dues change for another reason goes back and keeps the amount", async () => {
  const { user, queryClient, setOwed, unanswered, holdDues, releaseDues } = renderCollect({
    owed: julyAndAugust,
  });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());

  // While they are read again the preview stays as it was, and only Confirm
  // waits. The same dues change nothing.
  holdDues();
  await saveElsewhere(queryClient);
  expect(confirm()).toBeDisabled();
  expect(screen.getByRole("listitem")).toHaveTextContent("Rent · 12 JulRs 7settled");
  releaseDues();
  await waitFor(() => expect(confirm()).toBeEnabled());

  setOwed(julyAndAugust.slice(1));
  await saveElsewhere(queryClient);
  expect(await screen.findByText(/What is owed has changed/)).toBeInTheDocument();
  expect(amountReceived()).toHaveTextContent(/^Rs 7$/);
  expect(unanswered.post).not.toHaveBeenCalled();
});

test("GAP-290: when the dues cannot be read, Confirm waits and the read can be tried again", async () => {
  const { user, get, queryClient } = renderCollect({ owed: julyAndAugust });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());
  get.mockRejectedValueOnce(new Error("network"));
  await saveElsewhere(queryClient);
  await screen.findByRole("alert");
  expect(confirm()).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(confirm()).toBeEnabled());
});

test("GAP-321: dues that were read and then could not be read again are not paid against", async () => {
  const { user, get, queryClient } = renderCollect({ owed: julyAndAugust });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());
  get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await act(() => queryClient.refetchQueries({ queryKey: ["dues-to-pay"] }));
  await screen.findByRole("alert");
  expect(confirm()).toBeDisabled();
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

const tapToggle = () => fireEvent.click(screen.getByText("toggle"));

/** The sheet opened from a due, or from the plain button, as the lease screen opens it. */
function renderFromDues(owed: LeaseObligationRow[]) {
  const reads: { rows: LeaseObligationRow[]; answer: () => void }[] = [];
  let current = owed;
  const get = vi.fn(
    () =>
      new Promise<LeaseObligationRow[]>((resolve) => {
        // What the server held when the read reached it, not when it is answered.
        const rows = current;
        reads.push({ rows, answer: () => resolve(rows) });
      }),
  );
  function Screen() {
    const [opened, setOpened] = useState<{ open: boolean; due?: string }>({ open: false });
    return (
      <>
        <button onClick={() => setOpened({ open: true, due: "o1" })}>from July</button>
        <button onClick={() => setOpened({ open: true, due: "o2" })}>from August</button>
        <button onClick={() => setOpened({ open: true })}>plain</button>
        <button onClick={() => setOpened((o) => ({ ...o, open: false }))}>shut</button>
        <CollectPaymentSheet
          open={opened.open}
          onOpenChange={(open) => setOpened((o) => ({ ...o, open }))}
          customerId="c1"
          customerName="Acme Traders"
          today={today}
          onCollected={() => {}}
          {...(opened.due !== undefined ? { initialDueId: opened.due } : {})}
        />
      </>
    );
  }
  const { queryClient } = renderWithProviders(<Screen />, { get: get as never });
  return {
    queryClient,
    reads,
    setOwed: (rows: LeaseObligationRow[]) => {
      current = rows;
    },
    tap: (name: string) => fireEvent.click(screen.getByText(name)),
    answerAll: () =>
      act(async () => {
        for (const read of reads) read.answer();
        await Promise.resolve();
      }),
  };
}

test.each([
  ["another due", "from August", "Rs 300"],
  ["no due", "plain", "Rs 0"],
])(
  "GAP-290: closed before the dues were read, then opened from %s, the first due's amount is not filled in",
  async (_name, second, filled) => {
    const { tap, reads, answerAll } = renderFromDues([
      { ...olderDue, amountMinor: "70000" },
      { ...newerDue, amountMinor: "30000" },
    ]);
    tap("from July");
    await screen.findByText("Checking what is owed…");
    tap("shut");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await answerAll();
    const before = reads.length;

    tap(second);
    await screen.findByRole("dialog");
    expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
    // Only a read asked for by this opening may fill the amount in.
    expect(reads.length).toBe(before + 1);
    await answerAll();
    await waitFor(() => expect(amountReceived()).toHaveTextContent(new RegExp(`^${filled}$`)));
  },
);

test("GAP-290: opened from another due while the sheet is still sliding away, only that due is filled in", async () => {
  // A browser keeps a closing sheet mounted until its animation ends; jsdom
  // has no animations, so the closed state is given one.
  const real = window.getComputedStyle.bind(window);
  const styles = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = real(element, pseudo);
    return new Proxy(style, {
      get(target, name) {
        if (name === "animationName") {
          return element.getAttribute("data-state") === "closed" ? "slide-away" : "none";
        }
        const value = Reflect.get(target, name, target) as unknown;
        return typeof value === "function" ? (value.bind(target) as unknown) : value;
      },
    });
  });
  try {
    const { tap, answerAll } = renderFromDues([
      { ...olderDue, amountMinor: "70000" },
      { ...newerDue, amountMinor: "30000" },
    ]);
    tap("from July");
    const sheet = await screen.findByRole("dialog");
    tap("shut");
    expect(sheet).toBeInTheDocument();
    expect(sheet).toHaveAttribute("data-state", "closed");

    tap("from August");
    expect(screen.getByRole("dialog")).toBe(sheet);
    await answerAll();
    await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 300$/));
  } finally {
    styles.mockRestore();
  }
});

test("GAP-290: a read from before a write-off never fills in an amount or a preview after it", async () => {
  const whole = { ...olderDue, amountMinor: "70000" };
  const { queryClient, tap, reads, setOwed } = renderFromDues([whole]);
  await waitFor(() => expect(reads).toHaveLength(1));
  setOwed([{ ...whole, writtenOffMinor: "40000", status: "part_paid" }]);
  await saveElsewhere(queryClient);
  tap("from July");
  await screen.findByRole("dialog");

  const answer = (read: (typeof reads)[number] | undefined) =>
    act(async () => {
      read?.answer();
      await Promise.resolve();
    });
  await answer(reads[0]);
  expect(screen.getByText("Checking what is owed…")).toBeInTheDocument();
  expect(amountReceived()).toHaveTextContent(/^Rs 0$/);
  await answer(reads.at(-1));
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 300$/));
});

test("GAP-290: a write that ends while the dues are being read starts the read again", async () => {
  const whole = { ...olderDue, amountMinor: "70000" };
  const { queryClient, tap, reads, setOwed, answerAll } = renderFromDues([whole]);
  tap("from July");
  await screen.findByRole("dialog");
  setOwed([{ ...whole, writtenOffMinor: "40000", status: "part_paid" }]);
  await saveElsewhere(queryClient);
  expect(reads.at(-1)?.rows[0]?.writtenOffMinor).toBe("40000");
  await answerAll();
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 300$/));
});

test("GAP-290: a later write-off is not 'your last entry', and does not clear what was typed", async () => {
  const { user, queryClient, unanswered, setOwed, holdDues, releaseDues } = renderCollect({
    owed: julyAndAugust,
  });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());
  await byKey(user).click(confirm());
  unanswered.answer({ id: "first" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // The dues are read again, so the payment is in them.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  holdDues();
  setOwed([{ ...newerDue, amountMinor: "700", writtenOffMinor: "100", status: "part_paid" }]);
  await saveElsewhere(queryClient);
  tapToggle();
  await screen.findByRole("dialog");
  expect(screen.queryByText("Your last entry was saved.")).toBeNull();
  await typeAmount(user, "700");
  releaseDues();
  expect(await screen.findByText(/held as credit/)).toHaveTextContent("Rs 1");
  expect(screen.getByText(/Received/)).toHaveTextContent("Received Rs 7");
});

test("GAP-290: an amount typed after the last entry was answered, before the dues are read, is cleared", async () => {
  const { user, unanswered, holdDues, releaseDues } = renderCollect({ owed: julyAndAugust });
  await typeAmount(user, "700");
  await waitFor(() => expect(confirm()).toBeEnabled());
  await byKey(user).click(confirm());
  await reopenSheet();
  // This opening's own dues are read before the payment is answered.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  holdDues();
  unanswered.answer({ id: "first" });
  expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  await typeAmount(user, "700");
  releaseDues();
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 0$/));
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  expect(unanswered.post).toHaveBeenCalledTimes(1);
});

test("offline, the last dues read still serve, until a write has ended since", async () => {
  const { user, queryClient } = renderCollect({ owed: julyAndAugust, initialDueId: "o1" });
  await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 7$/));
  try {
    onlineManager.setOnline(false);
    await reopenSheet();
    await waitFor(() => expect(amountReceived()).toHaveTextContent(/^Rs 7$/));
    await typeAmount(user, "");
    await waitFor(() => expect(confirm()).toBeEnabled());

    // One whose answer was lost: it may have been saved.
    await act(() =>
      queryClient
        .getMutationCache()
        .build(queryClient, {
          networkMode: "always",
          mutationFn: () => Promise.reject(new Error()),
        })
        .execute(undefined)
        .catch(() => undefined),
    );
    expect(confirm()).toBeDisabled();
  } finally {
    onlineManager.setOnline(true);
  }
  await waitFor(() => expect(confirm()).toBeEnabled());
});
