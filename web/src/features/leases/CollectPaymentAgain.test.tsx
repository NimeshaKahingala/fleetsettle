import { asBusinessDate } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ToastViewport } from "../../design/primitives/Toast.js";
import { byKey } from "../../test/byKey.js";
import { ApiError, MAY_HAVE_BEEN_SAVED, NoAnswerError } from "../../lib/api.js";
import { paymentsServer, dueOf, type PaymentBody } from "../../test/paymentsServer.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ReopenableSheet } from "../../test/ReopenableSheet.js";
import { CollectPaymentSheet } from "./CollectPaymentSheet.js";

/**
 * GAP-317: a payment whose answer was lost, tried again. GAP-319: what is owed
 * changing while the sheet is open. GAP-392: what those two left.
 */
const today = asBusinessDate("2026-07-15");
const REUSED = "This was already saved, with different details.";

const july = dueOf("july", "2026-07-12");
const august = dueOf("august", "2026-08-12");

/** What becomes of one request to save. */
type Fate = "answered" | "answer lost" | "never arrived" | Error;

function server(owed: LeaseObligationRow[]) {
  const business = paymentsServer(owed);
  const state = {
    fates: [] as Fate[],
    sent: [] as PaymentBody[],
    reads: 0,
    /** Held back until it is released. */
    wait: null as Promise<void> | null,
    readFails: null as Error | null,
    /** It answers as it did before GAP-317. */
    isOlder: false,
  };
  return {
    ...business,
    state,
    get: async () => {
      state.reads += 1;
      const now = business.open();
      await state.wait;
      if (state.readFails !== null) throw state.readFails;
      return now;
    },
    post: async (_path: string, sent: unknown) => {
      const body = sent as PaymentBody;
      state.sent.push(body);
      const fate = state.fates.shift() ?? "answered";
      if (fate instanceof Error) throw fate;
      if (fate === "never arrived") throw new NoAnswerError(new Error("network"));
      const answer = business.pay(body);
      await state.wait;
      if (fate === "answer lost") throw new NoAnswerError(new Error("network"));
      if (answer === null) throw new ApiError(409, "REQUEST_KEY_REUSED", REUSED, "req-1");
      return state.isOlder
        ? {
            ...answer,
            allocations: answer.allocations.map(({ obligationId, amountMinor }) => ({
              obligationId,
              amountMinor,
            })),
          }
        : answer;
    },
  };
}

function renderCollect(owed: LeaseObligationRow[] = [july, august], initialDueId?: string) {
  const api = server(owed);
  const ui = (customerId: string, customerName: string) => (
    <>
      <ReopenableSheet>
        {(open, setOpen) => (
          <CollectPaymentSheet
            open={open}
            onOpenChange={setOpen}
            customerId={customerId}
            customerName={customerName}
            today={today}
            onCollected={() => {}}
            {...(initialDueId !== undefined ? { initialDueId } : {})}
          />
        )}
      </ReopenableSheet>
      <ToastViewport />
    </>
  );
  const { rerender } = renderWithProviders(ui("c1", "Acme Traders"), {
    get: api.get as never,
    post: api.post as never,
  });
  return {
    ...api,
    /** The screen goes on to another customer. */
    showCustomer: (id: string, name: string) => rerender(ui(id, name)),
  };
}

const user = userEvent.setup();
const tap = (name: string) => user.click(screen.getByRole("button", { name }));
const changeAmount = () =>
  byKey(user).click(screen.getByRole("button", { name: "Change allocation" }));
const confirm = () => screen.getByRole("button", { name: "Confirm" });
const amount = () => screen.getByRole("textbox", { name: "Amount received" });
const lines = () => screen.queryAllByRole("listitem").map((item) => item.textContent);
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const comeBack = () => {
  act(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
};

async function preview(digits: string) {
  for (const digit of digits) await tap(digit);
  await tap("Save");
  await waitFor(() => expect(confirm()).toBeEnabled());
}
/** Types an amount and loses the answer to it. */
async function loseAnswer(api: ReturnType<typeof renderCollect>, fate: Fate, digits = "700") {
  await preview(digits);
  api.state.fates = [fate];
  await byKey(user).click(confirm());
  expect(await screen.findByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();
  await settle();
}
/** A tap sooner than half a second after the button appears is not taken for it; a key is. */
const done = () => fireEvent.click(screen.getByRole("button", { name: "Done" }));
const keys = ({ state }: ReturnType<typeof renderCollect>) =>
  new Set(state.sent.map(({ requestKey }) => requestKey)).size;

const JULY = "Rent · 12 JulRs 7settled";
const AUGUST = "Rent · 12 AugRs 7settled";
const MOVED = "What is owed has changed. Check the amount.";
const MOVED_SINCE = "What is owed has changed since this was sent. This payment may be why.";
const SAVED = "Saved. This is where the money went:";
const SAVED_ELSEWHERE = "Saved, but what was owed had changed. This is where the money went:";

afterEach(() => {
  onlineManager.setOnline(true);
});

describe("GAP-317: the answer was lost", () => {
  test.each([
    ["Confirm again", () => Promise.resolve()],
    [
      "back to the amount, and Save with nothing changed",
      async () => {
        await changeAmount();
        expect(amount()).toHaveTextContent(/^Rs 7$/);
        expect(screen.queryByText(MOVED)).toBeNull();
        await tap("Save");
      },
    ],
  ])(
    "it had been saved: %s keeps its preview and key, then says what it settled",
    async (_, go) => {
      const api = renderCollect();
      await loseAnswer(api, "answer lost");
      expect(lines()).toEqual([JULY]);
      expect(screen.getByText(MOVED_SINCE)).toBeInTheDocument();
      await go();
      expect(lines()).toEqual([JULY]);
      expect(screen.getByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();

      await byKey(user).click(confirm());
      expect(await screen.findByText(SAVED)).toHaveFocus();
      expect(lines()).toEqual([JULY]);
      expect(api.state.sent).toHaveLength(2);
      expect(api.state.sent[1]).toEqual(api.state.sent[0]);
      expect(api.recorded()).toBe(1);

      done();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(screen.getByText("toggle"));
      await screen.findByRole("dialog");
      expect(screen.queryByText(/earlier entry|last entry|Saved/)).toBeNull();
      expect(amount()).toHaveTextContent(/^Rs 0$/);
    },
  );

  test("it had not been saved: the preview still stands, and Confirm saves it", async () => {
    const api = renderCollect();
    await loseAnswer(api, "never arrived");
    expect(lines()).toEqual([JULY]);
    expect(screen.queryByText(MOVED_SINCE)).toBeNull();
    await byKey(user).click(confirm());
    await screen.findByText(SAVED);
    expect(lines()).toEqual([JULY]);
    expect([api.recorded(), keys(api)]).toEqual([1, 1]);
  });

  test("it had not been saved and somebody else collected July: what it settled is said, not what was previewed", async () => {
    const api = renderCollect();
    await preview("700");
    api.state.fates = ["never arrived"];
    api.change((rows) => rows.slice(1));
    await byKey(user).click(confirm());
    expect(await screen.findByText(MOVED_SINCE)).toBeInTheDocument();
    expect(lines()).toEqual([JULY]);
    await byKey(user).click(confirm());
    await screen.findByText(SAVED_ELSEWHERE);
    expect(lines()).toEqual([AUGUST]);
  });

  test.each([
    ["the amount", () => tap("5")],
    [
      "the date",
      () => {
        fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-07-14" } });
        return Promise.resolve();
      },
    ],
  ])(
    "%s changed after it was saved: still the same entry, so refused, and as it was it is told",
    async (_, change) => {
      const api = renderCollect();
      await loseAnswer(api, "answer lost");
      await changeAmount();
      await change();
      await tap("Save");
      // Previewed on what is owed now: if it is a payment at all, it is a new one.
      await waitFor(() => expect(confirm()).toBeEnabled());
      expect(lines()[0]).toMatch(/12 Aug/);
      expect(screen.getByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();
      await byKey(user).click(confirm());
      expect(await screen.findByText(REUSED)).toBeInTheDocument();
      expect([api.recorded(), keys(api)]).toEqual([1, 1]);

      await changeAmount();
      fireEvent.change(screen.getByLabelText("Date"), { target: { value: today } });
      while (amount().textContent !== "Rs 7") await tap("Backspace");
      await tap("Save");
      expect(lines()).toEqual([JULY]);
      await byKey(user).click(confirm());
      await screen.findByText(SAVED);
      expect(lines()).toEqual([JULY]);
    },
  );

  test("changed, and the first had not been saved: the changed one is saved, once, and told", async () => {
    const api = renderCollect();
    await loseAnswer(api, "never arrived");
    await changeAmount();
    for (const key of ["Backspace", "Backspace", "Backspace", "3", "0", "0"]) await tap(key);
    await tap("Save");
    await waitFor(() => expect(confirm()).toBeEnabled());
    await byKey(user).click(confirm());
    await screen.findByText(SAVED);
    expect(lines()).toEqual(["Rent · 12 JulRs 3part paid"]);
    expect([api.recorded(), keys(api)]).toEqual([1, 1]);
  });

  test("only the date changed, and the dues slow to come: no preview until they are there, then the new one", async () => {
    const api = renderCollect();
    await preview("700");
    let release: () => void = () => undefined;
    api.state.fates = ["never arrived"];
    api.change((rows) => rows.slice(1));
    api.state.wait = new Promise((resolve) => (release = resolve));
    await byKey(user).click(confirm());
    await screen.findByText(MAY_HAVE_BEEN_SAVED);
    await changeAmount();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-07-14" } });
    await tap("Save");
    expect(lines()).toEqual([]);
    expect(screen.getByText("Checking what is owed…")).toBeInTheDocument();
    release();
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(lines()).toEqual([AUGUST]);
  });

  test("more than is owed, over a lease and a trip: the answer has each due, and the credit", async () => {
    const fare = dueOf("fare", "2026-07-20", { kind: "trip_fare", amountMinor: "300" });
    const api = renderCollect([july, fare]);
    await loseAnswer(api, "answer lost", "1500");
    await byKey(user).click(confirm());
    await screen.findByText(SAVED);
    expect(lines()).toEqual([JULY, "Trip fare · 20 JulRs 3settled"]);
    expect(screen.getByText(/held as credit/)).toHaveTextContent("held as credit: Rs 5");
  });

  test.each([
    ["cannot be read", { readFails: new ApiError(500, "INTERNAL_ERROR", "No", "r1") }],
    ["are slow to come", { wait: new Promise<void>(() => undefined) }],
  ])("the dues %s: the same payment can still be tried again", async (_, fault) => {
    const api = renderCollect();
    await preview("700");
    api.state.fates = ["never arrived"];
    Object.assign(api.state, fault);
    await byKey(user).click(confirm());
    await screen.findByText(MAY_HAVE_BEEN_SAVED);
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Checking what is owed…")).toBeNull();
    expect(lines()).toEqual([JULY]);
    expect(confirm()).toBeEnabled();
    // A changed one is previewed on the dues, so it waits for them.
    await changeAmount();
    await tap("5");
    await tap("Save");
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });

  test("with no connection since, it is held, and what it settled is told when it is sent", async () => {
    const api = renderCollect();
    await loseAnswer(api, "answer lost");
    act(() => onlineManager.setOnline(false));
    comeBack();
    await byKey(user).click(confirm());
    expect(
      await screen.findByText(/^About your last entry: .*waiting for a connection/),
    ).toBeInTheDocument();
    expect(lines()).toEqual([JULY]);
    act(() => onlineManager.setOnline(true));
    await screen.findByText(SAVED);
    expect(lines()).toEqual([JULY]);
    expect(api.recorded()).toBe(1);
  });

  test("a server from before this page does not say where the money went: the sheet closes, as it did", async () => {
    const api = renderCollect();
    await loseAnswer(api, "answer lost");
    api.state.isOlder = true;
    await byKey(user).click(confirm());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.recorded()).toBe(1);
  });
});

describe("GAP-319: coming back to a sheet left open", () => {
  const without = (rows: LeaseObligationRow[]) => rows.slice(1);
  const first =
    (over: Partial<LeaseObligationRow>) =>
    ([row, ...rest]: LeaseObligationRow[]) => [
      { ...(row as LeaseObligationRow), ...over },
      ...rest,
    ];

  test.each([
    ["collected", without, [AUGUST]],
    [
      "part waived",
      first({ waivedMinor: "300", status: "part_paid" }),
      ["Rent · 12 JulRs 4settled", "Rent · 12 AugRs 3part paid"],
    ],
    [
      "part written off",
      first({ writtenOffMinor: "300", status: "part_paid" }),
      ["Rent · 12 JulRs 4settled", "Rent · 12 AugRs 3part paid"],
    ],
    [
      "joined by an older one",
      (rows: LeaseObligationRow[]) => [dueOf("june", "2026-06-12"), ...rows],
      ["Rent · 12 JunRs 7settled"],
    ],
  ])(
    "the due was %s meanwhile: the preview goes, the amount stays, and it says so",
    async (_, to, after) => {
      const api = renderCollect();
      await preview("700");
      const before = api.state.reads;
      api.change(to);
      comeBack();
      expect(await screen.findByText(MOVED)).toBeInTheDocument();
      expect(api.state.reads).toBe(before + 1);
      expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
      // The pad is under a thumb on its way to Confirm: a tap this soon is not for it.
      for (const key of ["Backspace", "0", "Save"]) await tap(key);
      expect(amount()).toHaveTextContent(/^Rs 7$/);
      await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
      await tap("Save");
      await waitFor(() => expect(confirm()).toBeEnabled());
      expect(lines()).toEqual(after);
      expect(api.state.sent).toEqual([]);
    },
  );

  test.each([
    ["nothing changed", (rows: LeaseObligationRow[]) => rows],
    [
      "a due was added that this payment does not reach",
      (rows: LeaseObligationRow[]) => [...rows, dueOf("september", "2026-09-12")],
    ],
  ])("%s: Confirm waits for the read, and the preview stays", async (_, to) => {
    const api = renderCollect();
    await preview("700");
    let release: () => void = () => undefined;
    api.state.wait = new Promise((resolve) => (release = resolve));
    api.change(to);
    comeBack();
    expect(confirm()).toBeDisabled();
    expect(screen.getByText("Checking what is owed…")).toBeInTheDocument();
    expect(lines()).toEqual([JULY]);
    release();
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(lines()).toEqual([JULY]);
    expect(screen.queryByText(MOVED)).toBeNull();
  });

  test("a read asked for before the return does not answer for it", async () => {
    const api = renderCollect();
    await preview("700");
    const releases: (() => void)[] = [];
    const hold = () => {
      api.state.wait = new Promise((resolve) => releases.push(resolve));
    };
    hold();
    comeBack();
    api.change(without);
    hold();
    comeBack();
    releases[0]?.();
    await settle();
    expect(confirm()).toBeDisabled();
    releases[1]?.();
    expect(await screen.findByText(MOVED)).toBeInTheDocument();
  });

  test("the dues cannot be read: the preview stays, Confirm waits, and it can be tried again", async () => {
    const api = renderCollect();
    await preview("700");
    api.state.readFails = new ApiError(500, "INTERNAL_ERROR", "No", "r1");
    comeBack();
    await screen.findByRole("alert");
    expect(lines()).toEqual([JULY]);
    expect(confirm()).toBeDisabled();
    api.state.readFails = null;
    await tap("Try again");
    await waitFor(() => expect(confirm()).toBeEnabled());
  });

  test("with no connection the last dues still serve, and are read when it is back", async () => {
    const api = renderCollect();
    await preview("700");
    const before = api.state.reads;
    act(() => onlineManager.setOnline(false));
    comeBack();
    comeBack();
    expect(confirm()).toBeEnabled();
    api.change(without);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText(MOVED)).toBeInTheDocument();
    expect(api.state.reads).toBe(before + 1);
  });

  test("with no connection for an hour, they still serve", async () => {
    renderCollect();
    await preview("700");
    act(() => onlineManager.setOnline(false));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      comeBack();
      await act(() => vi.advanceTimersByTimeAsync(3_600_000));
      comeBack();
      expect(confirm()).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("a filled-in amount whose due has changed says so, and keeps what is on the pad", async () => {
    const api = renderCollect([july, august], "july");
    await waitFor(() => expect(amount()).toHaveTextContent(/^Rs 7$/));
    await tap("5");
    comeBack();
    await settle();
    expect(screen.queryByText(MOVED)).toBeNull();
    api.change(first({ waivedMinor: "300", status: "part_paid" }));
    comeBack();
    expect(await screen.findByText(MOVED)).toBeInTheDocument();
    expect(amount()).toHaveTextContent(/^Rs 70\.05$/);
  });

  test("an amount typed and not yet previewed is left as it is, with nothing to say", async () => {
    const api = renderCollect();
    for (const digit of "70") await tap(digit);
    api.change(without);
    comeBack();
    await settle();
    expect(screen.queryByText(MOVED)).toBeNull();
    await preview("0");
    expect(lines()).toEqual([AUGUST]);
  });

  test("another amount after a preview is previewed, and is no change in what is owed", async () => {
    renderCollect();
    await preview("700");
    await changeAmount();
    await tap("5");
    await tap("Save");
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(lines()).toEqual([JULY, AUGUST]);
    expect(screen.queryByText(MOVED)).toBeNull();
  });

  test("back at the amount after a preview, a change in the dues is said there", async () => {
    const api = renderCollect();
    await preview("700");
    await changeAmount();
    api.change(without);
    comeBack();
    expect(await screen.findByText(MOVED)).toBeInTheDocument();
    expect(amount()).toHaveTextContent(/^Rs 7$/);
  });

  test("closed, it reads nothing on a return", async () => {
    const api = renderCollect();
    await preview("700");
    fireEvent.click(screen.getByText("toggle"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const before = api.state.reads;
    comeBack();
    await settle();
    expect(api.state.reads).toBe(before);
  });

  test("during the save nothing moves, whatever the dues then read", async () => {
    const api = renderCollect();
    await preview("700");
    let release: () => void = () => undefined;
    api.state.wait = new Promise((resolve) => (release = resolve));
    await byKey(user).click(confirm());
    await waitFor(() => expect(api.recorded()).toBe(1));
    // Read after it was saved, and before it is answered.
    api.state.wait = null;
    comeBack();
    await settle();
    expect(lines()).toEqual([JULY]);
    expect(confirm()).toBeDisabled();
    expect(screen.queryByText(MOVED)).toBeNull();
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("refused, with the dues changed during the save: then it goes back and says so", async () => {
    const api = renderCollect();
    await preview("700");
    api.state.fates = [new ApiError(409, "PERIOD_CLOSED", "July is closed", "req-2")];
    api.change(without);
    await byKey(user).click(confirm());
    expect(await screen.findByText(MOVED)).toBeInTheDocument();
    expect(screen.getByText("July is closed")).toBeInTheDocument();
    expect(amount()).toHaveTextContent(/^Rs 7$/);
  });

  test("collected by somebody else with nobody coming back to the app: what was settled is told", async () => {
    const api = renderCollect();
    await preview("700");
    api.change(without);
    await byKey(user).click(confirm());
    await screen.findByText(SAVED_ELSEWHERE);
    expect(lines()).toEqual([AUGUST]);
    // Where Confirm was a moment ago: a tap this soon was meant for that.
    await tap("Done");
    expect(screen.getByText(SAVED_ELSEWHERE)).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    await tap("Done");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("GAP-392: sent only once it could be read, and then told truly", () => {
  const PART = "Rent · 12 JulRs 3";
  const ofJuly = (over: Partial<LeaseObligationRow>) => (rows: LeaseObligationRow[]) =>
    rows.map((row) => (row.id === "july" ? { ...row, ...over } : row));
  const atLeast = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

  test("a tap on Confirm as the preview appears was meant for the pad's Save: nothing is sent", async () => {
    const api = renderCollect();
    await preview("700");
    await user.click(confirm());
    await tap("Change allocation");
    expect(lines()).toEqual([JULY]);
    await atLeast(600);
    expect(api.state.sent).toEqual([]);
    await user.click(confirm());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.recorded()).toBe(1);
  });

  test("that it may have been saved is said in a region that was there to be read out", async () => {
    const api = renderCollect();
    await preview("700");
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();
    api.state.fates = ["never arrived"];
    await byKey(user).click(confirm());
    await waitFor(() => expect(region).toHaveTextContent(MAY_HAVE_BEEN_SAVED));
  });

  test.each([
    ["the rest waived", { waivedMinor: "400", status: "waived" }, "rest waived"],
    ["the rest written off", { writtenOffMinor: "400", status: "written_off" }, "rest written off"],
    ["the rest paid", { settledMinor: "700", status: "paid" }, "settled"],
  ] as const)(
    "%s since: it says so, and not that what was owed had changed",
    async (_, over, word) => {
      const api = renderCollect();
      await loseAnswer(api, "answer lost", "300");
      expect(lines()).toEqual([`${PART}part paid`]);
      api.change(ofJuly(over));
      await byKey(user).click(confirm());
      await screen.findByText(SAVED);
      expect(lines()).toEqual([`${PART}${word}`]);
      // The tick is for what was paid, and only for that.
      const mark = within(screen.getByRole("listitem")).getByText(word);
      const isPaid = word === "settled";
      expect(mark.querySelector("svg")).toHaveClass(
        isPaid ? "lucide-check" : "lucide-circle-slash",
      );
      expect(mark.classList.contains("text-good-ink")).toBe(isPaid);
    },
  );

  test.each([
    ["waived", { waivedMinor: "300", status: "part_paid" }],
    ["written off", { writtenOffMinor: "300", status: "part_paid" }],
  ] as const)(
    "part of it was %s before: paying the rest is as previewed, and the sheet closes",
    async (_, over) => {
      const api = renderCollect([{ ...july, ...over }, august]);
      await preview("400");
      expect(lines()).toEqual(["Rent · 12 JulRs 4settled"]);
      await byKey(user).click(confirm());
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(api.recorded()).toBe(1);
    },
  );

  test("its answer lost, another amount's lost too, then the first amount again: still July", async () => {
    const api = renderCollect();
    await loseAnswer(api, "answer lost");
    await changeAmount();
    await tap("5");
    await tap("Save");
    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(lines()[0]).toMatch(/12 Aug/);
    api.state.fates = ["never arrived"];
    await byKey(user).click(confirm());
    await waitFor(() => expect(api.state.sent).toHaveLength(2));
    await waitFor(() => expect(confirm()).toBeEnabled());

    await changeAmount();
    await tap("Backspace");
    await tap("Save");
    expect(lines()).toEqual([JULY]);
    await byKey(user).click(confirm());
    await screen.findByText(SAVED);
    expect(lines()).toEqual([JULY]);
    expect([api.recorded(), keys(api)]).toEqual([1, 1]);
  });

  /** Confirmed with no connection, and the sheet closed. Without digits, what is on its preview by now. */
  async function holdAndClose(
    api: ReturnType<typeof renderCollect>,
    digits: string | null = "700",
  ) {
    if (digits !== null) await preview(digits);
    act(() => onlineManager.setOnline(false));
    await byKey(user).click(confirm());
    await screen.findByText(/waiting for a connection/);
    fireEvent.click(screen.getByText("toggle"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    return api;
  }

  test("held, the sheet closed, and July collected meanwhile: the screen says where it went, until that is put away", async () => {
    const api = await holdAndClose(renderCollect([july, { ...august, amountMinor: "300" }]));
    api.change((rows) => rows.slice(1));
    act(() => onlineManager.setOnline(true));
    const said = await screen.findByText(
      "Rs 7 from Acme Traders was saved, but what was owed had changed.",
    );
    expect(
      screen.getByText("It went to: Rent · 12 Aug, Rs 3, settled; Rs 4 held as credit."),
    ).toBeInTheDocument();
    const dismiss = screen.getByRole("button", { name: /^Dismiss/ });
    // It came by itself, so a tap this soon was for what it moved.
    await user.click(dismiss);
    expect(said).toBeInTheDocument();
    await atLeast(600);
    await user.click(dismiss);
    expect(said).not.toBeInTheDocument();
  });

  test("held, the sheet closed, and saved as it was previewed: nothing more is said", async () => {
    const api = await holdAndClose(renderCollect());
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(api.recorded()).toBe(1));
    await settle();
    expect(screen.queryByText(/was saved/)).toBeNull();
  });

  test("its answer lost, held on the second try, the sheet closed, and saved as previewed: that is still told", async () => {
    const api = renderCollect();
    await loseAnswer(api, "answer lost");
    await holdAndClose(api, null);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText("Rs 7 from Acme Traders was saved.")).toBeInTheDocument();
    expect(screen.getByText("It went to: Rent · 12 Jul, Rs 7, settled.")).toBeInTheDocument();
    expect([api.recorded(), keys(api)]).toEqual([1, 1]);
  });

  test.each([
    ["another customer's screen is open", "c2", "Nimal Perera"],
    ["they have been renamed", "c1", "Acme Holdings"],
  ])("it names who paid, as the preview did, though %s by then", async (_, id, name) => {
    const api = await holdAndClose(renderCollect());
    api.change((rows) => rows.slice(1));
    api.showCustomer(id, name);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText(/^Rs 7 from Acme Traders was saved/)).toBeInTheDocument();
  });

  test("the heading says how many dues a payment is for, because the list may be cut", async () => {
    renderCollect();
    await preview("700");
    expect(screen.getByText(/^Received/)).toHaveTextContent(/^Received Rs 7 from Acme Traders$/);
    await changeAmount();
    for (const digit of ["Backspace", "Backspace", "Backspace", "1", "4", "0", "0"])
      await tap(digit);
    await tap("Save");
    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(screen.getByText(/^Received/)).toHaveTextContent("from Acme Traders, for 2 dues");
  });
});
