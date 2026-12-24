import type { BusinessSettingsResponse, MeResponse } from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { BusinessSettingsScreen } from "./BusinessSettingsScreen.js";

const OWNER_MANAGER: MeResponse = { userId: "u1", businessId: "b1", role: "owner_manager" };

const DEFAULTS: BusinessSettingsResponse = {
  autoWaiveThresholdMinor: "0",
  depositHoldDays: 30,
  paperworkWarnDays: 30,
  holdExpiryDays: 7,
};

const DEPOSIT_LABEL = "Days to hold a deposit after a rental ends";
const WAIVER_LABEL = "Waive extra mileage up to";
const DAYS_MESSAGE = "Enter a whole number of days from 1 to 365";

function renderScreen(
  api: { get?: ReturnType<typeof vi.fn>; patch?: ReturnType<typeof vi.fn> } = {},
  me: MeResponse = OWNER_MANAGER,
) {
  const get = api.get ?? vi.fn().mockResolvedValue(DEFAULTS);
  const patch =
    api.patch ??
    vi
      .fn()
      .mockImplementation((_path: string, body: object) =>
        Promise.resolve({ ...DEFAULTS, ...body }),
      );
  const user = userEvent.setup();
  const rendered = renderWithProviders(
    <BusinessSettingsScreen onBack={vi.fn()} />,
    { get, patch },
    undefined,
    me,
  );
  return { ...rendered, get, patch, user };
}

async function setDays(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  const input = await screen.findByLabelText(label);
  await user.clear(input);
  if (value !== "") await user.type(input, value);
}

/** `MoneyField`'s trigger is named by its value, not its label — scope to the label's wrapper (the same helper `SomethingElseSheet.test.tsx` uses). */
async function enterWaiverDigits(user: ReturnType<typeof userEvent.setup>, digits: string) {
  const wrapper = (await screen.findByText(WAIVER_LABEL)).parentElement;
  if (!wrapper) throw new Error("no wrapper for the waiver field");
  await user.click(within(wrapper).getByRole("button"));
  for (const d of digits) await user.click(screen.getByRole("button", { name: d }));
  await user.click(screen.getByRole("button", { name: "Save" }));
}

const saveButton = () => screen.getByRole("button", { name: "Save settings" });

describe("BusinessSettingsScreen (UI M-40, FL F-1.12)", () => {
  test("shows Loading… until the read answers, then each figure with its plain-words label", async () => {
    let resolve: (v: BusinessSettingsResponse) => void = () => {};
    const get = vi.fn().mockReturnValue(new Promise((r) => (resolve = r)));
    renderScreen({ get });

    expect(screen.getByText("Loading…")).toBeInTheDocument();
    resolve(DEFAULTS);

    expect(await screen.findByLabelText(DEPOSIT_LABEL)).toHaveValue("30");
    expect(screen.getByLabelText("Days of warning before paperwork expires")).toHaveValue("30");
    expect(screen.getByLabelText("Days a trip hold lasts")).toHaveValue("7");
    expect(screen.getByText(WAIVER_LABEL)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/api/business-settings");
    // §9.6: the column names never reach the interface.
    expect(screen.queryByText(/threshold|expiry/i)).not.toBeInTheDocument();
  });

  test("a failed read is a failure, never an empty form", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    renderScreen({ get });

    expect(
      await screen.findByRole("alert", { name: "Couldn't load the business settings" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save settings" })).not.toBeInTheDocument();
  });

  test("sends only the figure that changed, says Saved, and refreshes every Home read", async () => {
    const { user, patch, queryClient } = renderScreen();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    await setDays(user, DEPOSIT_LABEL, "10");
    await user.click(saveButton());

    expect(patch).toHaveBeenCalledWith("/api/business-settings", { depositHoldDays: 10 });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["home"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["business-settings"] });
  });

  test("the waiver limit is entered on the amount pad and sent as a string of minor units", async () => {
    const { user, patch } = renderScreen();

    await enterWaiverDigits(user, "500000");
    await user.click(saveButton());

    expect(patch).toHaveBeenCalledWith("/api/business-settings", {
      autoWaiveThresholdMinor: "500000",
    });
  });

  test.each([["0"], ["366"], ["1.5"], ["-3"], [""]])(
    'refuses "%s" days before sending anything',
    async (value) => {
      const { user, patch } = renderScreen();

      await setDays(user, DEPOSIT_LABEL, value);
      await user.click(saveButton());

      expect(await screen.findByText(DAYS_MESSAGE)).toBeInTheDocument();
      expect(screen.getByLabelText(DEPOSIT_LABEL)).toHaveAttribute("aria-invalid", "true");
      expect(patch).not.toHaveBeenCalled();
    },
  );

  test("refuses a waiver limit above Rs 100,000 before sending anything", async () => {
    const { user, patch } = renderScreen();

    await enterWaiverDigits(user, "10000001");
    await user.click(saveButton());

    expect(await screen.findByText("Enter an amount from Rs 0 to Rs 100,000")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  test("saving with nothing changed says so and sends nothing", async () => {
    const { user, patch } = renderScreen();
    await screen.findByLabelText(DEPOSIT_LABEL);

    await user.click(saveButton());

    expect(await screen.findByText("Nothing to change.")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  test("a refused save shows the server's own reason and no Saved note", async () => {
    const patch = vi
      .fn()
      .mockRejectedValue(
        new ApiError(403, "FORBIDDEN_CAPABILITY", "Not allowed for this role", ""),
      );
    const { user } = renderScreen({ patch });

    await setDays(user, "Days a trip hold lasts", "3");
    await user.click(saveButton());

    expect(await screen.findByText("Not allowed for this role")).toBeInTheDocument();
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
  });

  test.each<[string, MeResponse]>([
    ["a manager", { userId: "u2", businessId: "b1", role: "manager" }],
    ["a linked driver", { userId: "u3", businessId: "b1", role: "driver", driverId: "d1" }],
  ])("%s gets no form and no read at all", (_label, me) => {
    const { get } = renderScreen({}, me);

    expect(
      screen.getByText("Only an owner can see or change the business settings."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save settings" })).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});
