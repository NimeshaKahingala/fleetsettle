import { asBusinessDate } from "@fleetsettle/shared";
import type { CashPositionResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import {
  expectHeldEntryKeptApart,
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

async function fillBanking(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Record banking" }));
  await enterMoney(user, "Enter recorded amount", "50000");
  await enterMoney(user, "Enter counted amount", "50000");
  await user.type(screen.getByLabelText("Destination"), "BOC");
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

test("GAP-274: every try of one entry carries the key taken at the first tap", async () => {
  const user = userEvent.setup();
  const unanswered = unansweredPost();
  renderWithProviders(<CashScreen today={today} onSelectPartner={vi.fn()} onBack={vi.fn()} />, {
    get: vi.fn().mockResolvedValue(cash),
    post: unanswered.post,
  });

  await fillBanking(user);
  await expectOneKeyPerEntry(user, "Save banking", unanswered);
});

test.each(HELD_ENDINGS)(
  "GAP-274: an entry held offline is sent as it was, apart from the next one (%s)",
  async (ending) => {
    const user = userEvent.setup();
    const unanswered = unansweredPost();
    renderWithProviders(<CashScreen today={today} onSelectPartner={vi.fn()} onBack={vi.fn()} />, {
      get: vi.fn().mockResolvedValue(cash),
      post: unanswered.post,
    });

    await fillBanking(user);
    await expectHeldEntryKeptApart(user, "Save banking", unanswered, {
      ending,
      fillSecond: async () => {
        await user.click(screen.getByRole("button", { name: "Close" }));
        await user.click(await screen.findByRole("button", { name: "Record banking" }));
        // This sheet keeps what was typed until it is saved: 50000 becomes 500009.
        for (const field of [0, 1]) {
          await user.click(screen.getAllByRole("button", { name: /^Rs/ })[field] as HTMLElement);
          await user.click(screen.getByRole("button", { name: "9" }));
          await user.click(screen.getByRole("button", { name: "Save" }));
        }
        await user.type(screen.getByLabelText("Destination"), " 2");
        await user.type(screen.getByLabelText("Reference (optional)"), "slip 7");
      },
      first: {
        amountRecordedMinor: "50000",
        amountCountedMinor: "50000",
        bankedOn: today,
        destination: "BOC",
      },
      second: {
        amountRecordedMinor: "500009",
        amountCountedMinor: "500009",
        bankedOn: today,
        destination: "BOC 2",
        reference: "slip 7",
      },
    });
  },
);
