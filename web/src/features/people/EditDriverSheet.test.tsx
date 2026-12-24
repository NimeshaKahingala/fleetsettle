import { asBusinessDate } from "@fleetsettle/shared";
import type { DriverResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { expectIdentityReadsInvalidated, seedIdentityReads } from "../../test/identityReads.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { EditDriverSheet } from "./EditDriverSheet.js";

const today = asBusinessDate("2026-12-23");

const driver: DriverResponse = {
  id: "d1",
  name: "Sunil Pereara",
  mobile: "0771234567",
  driverDayFeeMinor: "150000",
  driverTripFeeMinor: null,
  licenceExpiry: "2026-12-31",
  settlementRhythm: "daily",
  settlementWeekday: null,
  archivedAt: null,
};

function renderSheet(patch = vi.fn().mockResolvedValue(driver), onOpenChange = vi.fn()) {
  const rendered = renderWithProviders(
    <EditDriverSheet open onOpenChange={onOpenChange} driver={driver} today={today} />,
    { patch },
  );
  return { ...rendered, patch, onOpenChange };
}

/** GAP-239: prefilled from the record, and only the changed field goes on the wire — PATCH, never POST (GAP-217's own lesson). */
test("prefills every field and sends only the corrected name", async () => {
  const user = userEvent.setup();
  const { patch, onOpenChange } = renderSheet();

  const name = screen.getByLabelText("Name");
  expect(name).toHaveValue("Sunil Pereara");
  expect(screen.getByLabelText("Mobile (optional)")).toHaveValue("0771234567");

  await user.clear(name);
  await user.type(name, "Sunil Perera");
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/driver/d1", { name: "Sunil Perera" }),
  );
  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});

test("a cleared mobile and a removed licence expiry go on the wire as null", async () => {
  const user = userEvent.setup();
  const { patch } = renderSheet();

  await user.clear(screen.getByLabelText("Mobile (optional)"));
  await user.click(screen.getByRole("button", { name: "Remove licence expiry" }));
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/driver/d1", { mobile: null, licenceExpiry: null }),
  );
});

/**
 * GAP-239 review: a fee set on the wrong driver must be removable, not only
 * lowered to Rs 0 — a Rs 0 trip fee pre-fills Rs 0 on every trip he is
 * booked for, and zero and unknown must look different (web/CLAUDE.md).
 */
test("a removed driver day fee goes on the wire as null; an unset fee offers no Remove", async () => {
  const user = userEvent.setup();
  const { patch } = renderSheet();

  // The trip fee is unset on this record, so there is nothing to remove.
  expect(screen.queryByRole("button", { name: "Remove driver trip fee" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Remove driver day fee" }));
  expect(screen.queryByRole("button", { name: "Remove driver day fee" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/driver/d1", { driverDayFeeMinor: null }),
  );
});

test("a driver trip fee once set can be removed again, sending null", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue(driver);
  renderWithProviders(
    <EditDriverSheet
      open
      onOpenChange={vi.fn()}
      driver={{ ...driver, driverTripFeeMinor: "250000" }}
      today={today}
    />,
    { patch },
  );

  await user.click(screen.getByRole("button", { name: "Remove driver trip fee" }));
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/driver/d1", { driverTripFeeMinor: null }),
  );
});

test("a new driver trip fee reaches the request as a wire string, never a number", async () => {
  const user = userEvent.setup();
  const { patch } = renderSheet();

  await user.click(screen.getByRole("button", { name: "Enter driver trip fee" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/driver/d1", { driverTripFeeMinor: "5" }),
  );
  const [, body] = patch.mock.calls[0] as [string, { driverTripFeeMinor: unknown }];
  expect(typeof body.driverTripFeeMinor).toBe("string");
});

test("nothing changed — no request, and the sheet says so", async () => {
  const user = userEvent.setup();
  const { patch } = renderSheet();

  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  expect(await screen.findByText("Nothing has changed yet.")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

test("a blank name is refused in words, and nothing is sent", async () => {
  const user = userEvent.setup();
  const { patch } = renderSheet();

  await user.clear(screen.getByLabelText("Name"));
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  expect(await screen.findByText("Name is required")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

test("the server's refusal is shown, and the sheet stays open", async () => {
  const user = userEvent.setup();
  const patch = vi
    .fn()
    .mockRejectedValue(new Error("This driver has been archived — unarchive them first"));
  const { onOpenChange } = renderSheet(patch);

  await user.clear(screen.getByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Someone");
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  expect(await screen.findByText(/unarchive them first/)).toBeInTheDocument();
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test("settlement rhythm is not offered here (F-1.12)", () => {
  renderSheet();
  expect(screen.queryByText(/Settles|Weekly/)).toBeNull();
});

test("GAP-239: a save invalidates every read that shows the driver's name or number", async () => {
  const user = userEvent.setup();
  const { queryClient, patch } = renderSheet();
  seedIdentityReads(queryClient);

  await user.clear(screen.getByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Sunil Perera");
  await user.click(screen.getByRole("button", { name: "Save driver details" }));

  await vi.waitFor(() => expect(patch).toHaveBeenCalled());
  await vi.waitFor(() => expectIdentityReadsInvalidated(queryClient));
});
