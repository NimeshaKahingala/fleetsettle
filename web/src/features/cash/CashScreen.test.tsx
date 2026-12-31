import { asBusinessDate } from "@fleetsettle/shared";
import type { CashPositionResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import {
  expectHeldEntryKeptApart,
  expectNoDoubtLeft,
  expectNothingLeftToSave,
  expectOneKeyPerEntry,
  HELD_ENDINGS,
  unansweredPost,
  UUID_RE,
} from "../../test/requestKey.js";
import { CashScreen } from "./CashScreen.js";

const today = asBusinessDate("2026-08-11");

const cash: CashPositionResponse = {
  partners: [{ userId: "u1", displayName: "Nimal", heldMinor: "800000" }],
  depositsHeldMinor: "300000",
  banked: [{ destination: "BOC", heldMinor: "1200000" }],
  driverAdvances: [],
};

async function enterMoney(
  user: ReturnType<typeof userEvent.setup>,
  buttonName: string,
  digits: string,
) {
  await user.click(screen.getByRole("button", { name: buttonName }));
  for (const digit of digits) {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
}

async function fillBanking(
  user: ReturnType<typeof userEvent.setup>,
  digits = "50000",
  destination = "BOC",
) {
  await user.click(await screen.findByRole("button", { name: "Record banking" }));
  await enterMoney(user, "Enter recorded amount", digits);
  await enterMoney(user, "Enter counted amount", digits);
  await user.type(screen.getByLabelText("Destination"), destination);
}

test("B2: Cash shows partner-held cash, deposits and banked destinations", async () => {
  const get = vi.fn().mockResolvedValue(cash);
  const onSelectPartner = vi.fn();
  renderWithProviders(
    <CashScreen today={today} onSelectPartner={onSelectPartner} onBack={vi.fn()} />,
    { get },
  );

  expect(await screen.findByText("Partners holding cash · 1")).toBeInTheDocument();
  expect(screen.getByText("Nimal")).toBeInTheDocument();
  expect(screen.getByText("Held as deposits")).toBeInTheDocument();
  expect(screen.getByText("Banked · 1")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Nimal/ }));
  expect(onSelectPartner).toHaveBeenCalledWith("u1");
});

test("B2: Cash records a banking event", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({
    id: "b1",
    fromUserId: "u1",
    amountRecordedMinor: "50000",
    amountCountedMinor: "50000",
    bankedOn: today,
    destination: "BOC",
    reference: null,
    discrepancyMinor: "0",
    discrepancyBearer: null,
  });
  renderWithProviders(<CashScreen today={today} onSelectPartner={vi.fn()} onBack={vi.fn()} />, {
    get: vi.fn().mockResolvedValue(cash),
    post,
  });

  await fillBanking(user);
  await user.click(screen.getByRole("button", { name: "Save banking" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/banking-event",
      expect.objectContaining({
        amountRecordedMinor: "50000",
        amountCountedMinor: "50000",
        destination: "BOC",
        // GAP-274/GAP-271: a client-generated idempotency key accompanies the write.
        requestKey: expect.stringMatching(UUID_RE) as string,
      }),
    ),
  );
});

/** Record banking filled in, with a request the test answers itself. */
async function filledBanking() {
  const user = userEvent.setup();
  const unanswered = unansweredPost();
  renderWithProviders(<CashScreen today={today} onSelectPartner={vi.fn()} onBack={vi.fn()} />, {
    get: vi.fn().mockResolvedValue(cash),
    post: unanswered.post,
  });
  await fillBanking(user);
  return { user, unanswered };
}

test("GAP-274: every try of one entry carries the key taken at the first tap", async () => {
  const { user, unanswered } = await filledBanking();
  await expectOneKeyPerEntry(user, "Save banking", unanswered);
});

test.each(HELD_ENDINGS)(
  "GAP-274: an entry held offline is sent as it was, apart from the next one (%s)",
  async (ending) => {
    const { user, unanswered } = await filledBanking();
    await expectHeldEntryKeptApart(user, "Save banking", unanswered, {
      ending,
      fillSecond: async () => {
        await user.click(screen.getByRole("button", { name: "Close" }));
        await fillBanking(user, "900", "HNB");
        await user.type(screen.getByLabelText("Reference (optional)"), "slip 7");
      },
      first: {
        amountRecordedMinor: "50000",
        amountCountedMinor: "50000",
        bankedOn: today,
        destination: "BOC",
      },
      second: {
        amountRecordedMinor: "900",
        amountCountedMinor: "900",
        bankedOn: today,
        destination: "HNB",
        reference: "slip 7",
      },
    });
  },
);

test("GAP-280: tried again after no answer and saved, it leaves no doubt behind", async () => {
  const { user, unanswered } = await filledBanking();
  await expectNoDoubtLeft(user, "Save banking", unanswered, async () => {
    await user.click(await screen.findByRole("button", { name: "Record banking" }));
  });
});

test("GAP-274: a sheet opened again during a save does not offer the same entry twice", async () => {
  const { user, unanswered } = await filledBanking();
  await expectNothingLeftToSave(user, "Save banking", unanswered, {
    reopen: async () => {
      await user.click(screen.getByRole("button", { name: "Close" }));
      await user.click(await screen.findByRole("button", { name: "Record banking" }));
    },
    expectEmpty: () => {
      expect(screen.getByText("Enter recorded amount")).toBeInTheDocument();
      expect(screen.getByText("Enter counted amount")).toBeInTheDocument();
      expect(screen.getByLabelText("Destination")).toHaveValue("");
    },
  });
});
