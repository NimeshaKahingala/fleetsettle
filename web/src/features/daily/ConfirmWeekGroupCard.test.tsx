import type { UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ConfirmWeekGroupCard } from "./ConfirmWeekGroupCard.js";

const day = (businessDate: string): UnconfirmedDayRecordRow => ({
  id: businessDate,
  dailyLeaseId: "dl1",
  vehicleId: "v1",
  vehicleRegistration: "CAB-1111",
  driverId: "d1",
  driverName: "Sunil",
  businessDate,
  expectedMinor: "500000",
});
const card = (...dates: string[]) => (
  <ConfirmWeekGroupCard
    dailyLeaseId="dl1"
    vehicleLabel="CAB-1111"
    driverLabel="Sunil"
    group={{
      days: dates.map(day),
      answered: [],
      listed: dates.map(day),
      waitsFor: null,
      height: 0,
    }}
    oneDay={{
      open: false,
      onOpenChange: vi.fn(),
      onSending: vi.fn(),
      onFailed: vi.fn(),
      onRecorded: vi.fn(),
    }}
  />
);

afterEach(() => {
  onlineManager.setOnline(true);
});

test("GAP-262: a write queued offline sends the days on the card at the tap, not those on it when sent", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({ confirmed: [], totalReceivedMinor: "0" });
  const { rerender } = renderWithProviders(card("2026-12-23", "2026-12-24"), { post });
  onlineManager.setOnline(false);
  await user.click(screen.getByRole("button", { name: /^Confirm all 2/ }));
  await screen.findByText("Not yet saved");
  rerender(card("2026-12-23", "2026-12-24", "2026-12-25"));
  act(() => {
    onlineManager.setOnline(true);
  });

  await waitFor(() => {
    expect(post).toHaveBeenCalledOnce();
  });
  expect(post).toHaveBeenCalledWith("/api/day-record/dl1/confirm-week", {
    dates: ["2026-12-23", "2026-12-24"],
  });
});
