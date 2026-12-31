import { asBusinessDate, type Minor } from "@fleetsettle/shared";
import { useQuery } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { AmountPad } from "../components/AmountPad.js";
import { DateField } from "../components/DateField.js";
import { EntityPicker, type EntityOption } from "../components/EntityPicker.js";
import { MoneyField } from "../components/MoneyField.js";
import { PhotoCapture } from "../components/PhotoCapture.js";
import { ReasonPicker } from "../components/ReasonPicker.js";
import { AppShell } from "../design/primitives/AppShell.js";
import { Checkbox } from "../design/primitives/Checkbox.js";
import { NativeSelect } from "../design/primitives/NativeSelect.js";
import { NoteField } from "../design/primitives/NoteField.js";
import { Sheet } from "../design/primitives/Sheet.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
import { LeaseHubScreen } from "../features/leases/LeaseHubScreen.js";
import { ApiError } from "./api.js";
import { leaveScreen, watchEntryFields } from "./entryOnScreen.js";

/**
 * M-28: signed out, the figures go, but never something the person has put in.
 * One test for each way there is of putting something in.
 */
let read: () => Promise<unknown>;
let screens = 0;
const refused = () =>
  Promise.reject<never>(new ApiError(401, "INVALID_TOKEN", "Invalid token", "r"));
const none = () => undefined;
const today = asBusinessDate("2026-08-10");

beforeAll(watchEntryFields);
beforeEach(() => {
  read = () => Promise.resolve("Rs 500");
  window.history.pushState(null, "", `/typed/${(screens += 1).toString()}`);
  leaveScreen();
});

/** Every kind of field there is, each beside the figure it is entered against. */
function Fields() {
  const [amount, setAmount] = useState<Minor | null>(null);
  const [date, setDate] = useState(today);
  const [driver, setDriver] = useState<EntityOption | null>(null);
  const [note, setNote] = useState("");
  const [bearer, setBearer] = useState("none");
  const [reasons, setReasons] = useState(false);
  const [reason, setReason] = useState("none");
  return (
    <>
      <AmountPad title="Received" onSave={none} />
      <MoneyField label="Quoted" valueMinor={amount} onChange={setAmount} />
      <DateField label="Paid on" value={date} onChange={setDate} today={today} />
      <EntityPicker
        label="Driver"
        options={[{ id: "d1", label: "Sunil" }]}
        value={driver}
        onChange={setDriver}
      />
      <NoteField value={note} onChange={setNote} />
      <NativeSelect aria-label="Movement">
        <option>Taken</option>
        <option>Refund</option>
      </NativeSelect>
      <Checkbox aria-label="Every day" />
      <button
        type="button"
        aria-pressed={bearer === "us"}
        onClick={() => setBearer((b) => (b === "us" ? "none" : "us"))}
      >
        We bear it
      </button>
      <PhotoCapture onCapture={none} />
      <button type="button" onClick={() => setReasons(true)}>
        Why: {reason}
      </button>
      <ReasonPicker
        open={reasons}
        onOpenChange={setReasons}
        title="Reasons"
        reasons={[{ key: "a", label: "Festival" }]}
        onSelect={({ label }) => setReason(label)}
      />
      <button type="button" onClick={none}>
        More
      </button>
    </>
  );
}

function TheSheet() {
  useQuery({ queryKey: ["figure"], queryFn: () => read() });
  return (
    <Sheet open onOpenChange={none} title="The form">
      <Fields />
    </Sheet>
  );
}

const tap =
  (...names: string[]) =>
  async (user: UserEvent) => {
    for (const name of names) {
      await user.click(await screen.findByRole("button", { name }));
    }
  };

const WAYS: [how: string, enter: (user: UserEvent) => unknown, kept: () => unknown][] = [
  [
    "a key of an amount pad",
    tap("7"),
    () => expect(screen.getByRole("textbox", { name: "Received" })).toHaveTextContent("0.07"),
  ],
  [
    "an amount opened, entered and saved",
    async (user) => {
      await user.click(screen.getByText("Enter quoted"));
      const pads = await screen.findAllByRole("button", { name: "5" });
      await user.click(pads[pads.length - 1] as HTMLElement);
      const saves = screen.getAllByRole("button", { name: "Save" });
      await user.click(saves[saves.length - 1] as HTMLElement);
    },
    () => screen.getByRole("button", { name: "Rs 0.05" }),
  ],
  [
    "a date picked",
    () => fireEvent.change(screen.getByLabelText(/^Paid on/), { target: { value: "2026-08-04" } }),
    () => expect(screen.getByLabelText(/^Paid on/)).toHaveValue("2026-08-04"),
  ],
  [
    "a date half typed, which the browser does not yet call a change",
    () => fireEvent.keyDown(screen.getByLabelText(/^Paid on/), { key: "0" }),
    () => screen.getByLabelText(/^Paid on/),
  ],
  [
    "a driver picked from a list",
    tap("Choose driver", "Sunil"),
    () => screen.getByRole("button", { name: "Driver: Sunil" }),
  ],
  [
    "a reason picked from a list",
    tap("Why: none", "Festival"),
    () => screen.getByRole("button", { name: "Why: Festival" }),
  ],
  [
    "a note typed",
    (user) => user.type(screen.getByLabelText("Note"), "rain"),
    () => expect(screen.getByLabelText("Note")).toHaveValue("rain"),
  ],
  [
    "a choice in a list of the browser's own",
    (user) => user.selectOptions(screen.getByLabelText("Movement"), "Refund"),
    () => expect(screen.getByLabelText("Movement")).toHaveValue("Refund"),
  ],
  [
    "a box ticked",
    (user) => user.click(screen.getByRole("checkbox")),
    () => expect(screen.getByRole("checkbox")).toBeChecked(),
  ],
  [
    "a choice pressed",
    tap("We bear it"),
    () => screen.getByRole("button", { name: "We bear it", pressed: true }),
  ],
  [
    "a photo taken",
    (user) =>
      user.upload(
        screen.getByLabelText("Add a photo file input"),
        new File(["x"], "a.jpg", { type: "image/jpeg" }),
      ),
    () => screen.getByRole("button", { name: "Capture photo photo" }),
  ],
];

const signedOutNow = async (queryClient: ReturnType<typeof renderWithProviders>["queryClient"]) => {
  read = refused;
  await act(() => queryClient.refetchQueries());
};

test.each(WAYS)("signed out after %s: the sheet stays, with it", async (_how, enter, kept) => {
  const user = userEvent.setup();
  const { queryClient } = renderWithProviders(
    <AppShell shell="operate">
      <TheSheet />
    </AppShell>,
  );
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  await enter(user);
  await signedOutNow(queryClient);
  expect(await screen.findByRole("dialog", { name: "The form" })).toBeVisible();
  expect(screen.queryByText("You've been signed out.")).toBeNull();
  kept();
});

const UNDONE: [how: string, act: (user: UserEvent) => unknown][] = [
  [
    "an amount pad opened and closed",
    async (user) => {
      await user.click(screen.getByText("Enter quoted"));
      await screen.findByRole("dialog", { name: "Quoted" });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Quoted" })).toBeNull());
    },
  ],
  [
    "an amount entered on a pad that is then closed",
    async (user) => {
      await user.click(screen.getByText("Enter quoted"));
      const pads = await screen.findAllByRole("button", { name: "5" });
      await user.click(pads[pads.length - 1] as HTMLElement);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Quoted" })).toBeNull());
    },
  ],
  [
    "a picker opened and closed",
    async (user) => {
      await tap("Choose driver")(user);
      await screen.findByRole("button", { name: "Sunil" });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("button", { name: "Sunil" })).toBeNull());
    },
  ],
  [
    "a list of reasons opened and closed",
    async (user) => {
      await tap("Why: none")(user);
      await screen.findByRole("button", { name: "Festival" });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("button", { name: "Festival" })).toBeNull());
    },
  ],
  [
    "a note typed and rubbed out",
    async (user) => {
      await user.type(screen.getByLabelText("Note"), "rain");
      await user.clear(screen.getByLabelText("Note"));
    },
  ],
  ["an amount keyed and taken back", tap("7", "Backspace")],
  [
    "a box ticked and unticked",
    async (user) => {
      await user.click(screen.getByRole("checkbox"));
      await user.click(screen.getByRole("checkbox"));
    },
  ],
  ["a choice pressed and pressed back", tap("We bear it", "We bear it")],
  [
    "a list of the browser's own put back",
    async (user) => {
      await user.selectOptions(screen.getByLabelText("Movement"), "Refund");
      await user.selectOptions(screen.getByLabelText("Movement"), "Taken");
    },
  ],
];

test.each(UNDONE)("signed out after %s: nothing was entered, and it goes", async (_how, act_) => {
  const user = userEvent.setup();
  const { queryClient } = renderWithProviders(
    <AppShell shell="operate">
      <TheSheet />
    </AppShell>,
  );
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  await act_(user);
  await signedOutNow(queryClient);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

/** A form in steps: a field on the first two, none on the last. */
function InSteps() {
  useQuery({ queryKey: ["figure"], queryFn: () => read() });
  const [step, setStep] = useState(0);
  const [who, setWho] = useState("");
  const [rent, setRent] = useState("");
  return (
    <>
      {step === 0 ? (
        <input id="who" aria-label="Who" value={who} onChange={(e) => setWho(e.target.value)} />
      ) : step === 1 ? (
        <input id="rent" aria-label="Rent" value={rent} onChange={(e) => setRent(e.target.value)} />
      ) : null}
      <p>Step {step}</p>
      <button type="button" onClick={() => setStep(step - 1)}>
        Back
      </button>
      <button type="button" onClick={() => setStep(step + 1)}>
        Next
      </button>
    </>
  );
}

const type = (label: string, text: string) => (user: UserEvent) =>
  user.type(screen.getByLabelText(label), text);
const clear = (label: string) => (user: UserEvent) => user.clear(screen.getByLabelText(label));

test.each<[string, ((user: UserEvent) => unknown)[], boolean]>([
  ["typed on the first step, then on the last", [type("Who", "a"), tap("Next", "Next")], true],
  ["typed on the second, then back", [tap("Next"), type("Rent", "5"), tap("Back")], true],
  [
    "both steps looked at, the second typed, then back",
    [type("Who", "a"), clear("Who"), tap("Next"), type("Rent", "5"), tap("Back")],
    true,
  ],
  [
    "typed on both, then the first rubbed out",
    [type("Who", "a"), tap("Next"), type("Rent", "5"), tap("Back"), clear("Who")],
    true,
  ],
  ["typed and rubbed out, then on", [type("Who", "a"), clear("Who"), tap("Next", "Next")], false],
  ["only looked through", [tap("Next", "Next", "Back")], false],
])("a form in steps, %s: kept is what was entered on any of them", async (_how, acts, stays) => {
  const user = userEvent.setup();
  const { queryClient } = renderWithProviders(
    <AppShell shell="operate">
      <InSteps />
    </AppShell>,
  );
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  for (const one of acts) await one(user);
  await signedOutNow(queryClient);
  if (stays) {
    expect(await screen.findByText(/You've been signed out\. What is shown/)).toBeVisible();
    expect(screen.getByText(/^Step/).closest(".covered")).toBeNull();
  } else {
    expect(await screen.findByText("You've been signed out.")).toBeVisible();
    expect(screen.getByText(/^Step/).closest(".covered")).not.toBeNull();
  }
});

test("signed out with nothing put in, whatever else was tapped: it goes", async () => {
  const user = userEvent.setup();
  const { queryClient } = renderWithProviders(
    <AppShell shell="operate">
      <TheSheet />
    </AppShell>,
  );
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  await tap("More")(user);
  await user.tab();
  await signedOutNow(queryClient);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("signed out on Collect payment's last step: the amount and how it is split stay", async () => {
  const user = userEvent.setup();
  const due = {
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
  const answers: Record<string, unknown> = {
    "/api/lease/l1": {
      id: "l1",
      vehicleId: "v1",
      customerId: "c1",
      status: "active",
      startDate: "2026-01-12",
      endDate: null,
      billingDay: 12,
      rentAmountMinor: "7000000",
      mileageDailyLimitKm: null,
      mileageExcessRateMinor: null,
      reminderDaysBefore: 3,
    },
    "/api/customer/c1": { id: "c1", customerType: "person", name: "Acme", mobile: null },
    "/api/lease/l1/obligation": [due],
    "/api/customer/c1/obligation": [due],
  };
  let out = false;
  const get = (path: string) => (out ? refused() : Promise.resolve(answers[path] ?? []));
  const { queryClient } = renderWithProviders(
    <AppShell shell="operate">
      <LeaseHubScreen leaseId="l1" onBack={none} onCloseLease={none} />
    </AppShell>,
    { get: get as never },
  );
  await tap("Collect payment")(user);
  const pad = await screen.findByRole("button", { name: "7" });
  await waitFor(() => expect(pad).toBeEnabled());
  await tap("7", "0", "0", "0", "0", "Save")(user);
  expect(await screen.findByRole("button", { name: /^Confirm/ })).toBeVisible();
  out = true;
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByRole("dialog", { name: "Collect payment" })).toBeVisible();
  expect(screen.getAllByText("Rs 700").length).toBeGreaterThan(0);
});
