import { asBusinessDate } from "@fleetsettle/shared";
import type { CashPositionResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { CashScreen } from "./CashScreen.js";

const today = asBusinessDate("2026-08-11");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  await user.click(await screen.findByRole("button", { name: "Record banking" }));
  await enterMoney(user, "Enter recorded amount", "50000");
  await enterMoney(user, "Enter counted amount", "50000");
  await user.type(screen.getByLabelText("Destination"), "BOC");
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

// GAP-274/GAP-271: a retry of one banking (the first attempt was a lost reply,
// surfaced as an error) must carry the *same* key so the server records it once.
test("a retry after a failed Save banking reuses the same request key", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({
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

  await user.click(await screen.findByRole("button", { name: "Record banking" }));
  await enterMoney(user, "Enter recorded amount", "50000");
  await enterMoney(user, "Enter counted amount", "50000");
  await user.type(screen.getByLabelText("Destination"), "BOC");
  await user.click(screen.getByRole("button", { name: "Save banking" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  // The button re-enables after the error; the manager taps Save banking again.
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "Save banking" })).toBeEnabled(),
  );
  await user.click(screen.getByRole("button", { name: "Save banking" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));

  const firstKey = (post.mock.calls[0]?.[1] as { requestKey: string }).requestKey;
  const secondKey = (post.mock.calls[1]?.[1] as { requestKey: string }).requestKey;
  expect(firstKey).toMatch(UUID_RE);
  expect(secondKey).toBe(firstKey);
});

test("Save banking is disabled while the write is in flight", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockImplementation(() => new Promise(() => {}));
  renderWithProviders(<CashScreen today={today} onSelectPartner={vi.fn()} onBack={vi.fn()} />, {
    get: vi.fn().mockResolvedValue(cash),
    post,
  });

  await user.click(await screen.findByRole("button", { name: "Record banking" }));
  await enterMoney(user, "Enter recorded amount", "50000");
  await enterMoney(user, "Enter counted amount", "50000");
  await user.type(screen.getByLabelText("Destination"), "BOC");
  await user.click(screen.getByRole("button", { name: "Save banking" }));

  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "Save banking" })).toBeDisabled(),
  );
  expect(post).toHaveBeenCalledTimes(1);
});
