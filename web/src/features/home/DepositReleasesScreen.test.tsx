import { asBusinessDate } from "@fleetsettle/shared";
import type { DepositReleaseRow } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { DepositReleasesScreen } from "./DepositReleasesScreen.js";

const today = asBusinessDate("2026-09-13");

const row: DepositReleaseRow = {
  depositId: "dep1",
  partyType: "customer",
  partyId: "c1",
  partyName: "Perera Tours",
  holdReleaseDate: "2026-07-01",
  heldMinor: "20000",
};

/**
 * GAP-230/F-2.7: the owner's own answer, 13 Sept 2026 — the release action
 * lives on this screen, not the party's own detail screen. The row's own
 * name/date must still open the party (unchanged from GAP-183), so both
 * targets are covered rather than only the new one.
 */
test("each row's own name/date still opens the party, unchanged", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const onSelectParty = vi.fn();
  renderWithProviders(
    <DepositReleasesScreen onBack={vi.fn()} onSelectParty={onSelectParty} today={today} />,
    { get },
  );

  await user.click(await screen.findByText("Perera Tours"));
  expect(onSelectParty).toHaveBeenCalledWith("customer", "c1");
});

test("the Release button opens the release sheet, not the party", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const onSelectParty = vi.fn();
  renderWithProviders(
    <DepositReleasesScreen onBack={vi.fn()} onSelectParty={onSelectParty} today={today} />,
    { get },
  );

  await user.click(await screen.findByRole("button", { name: "Release" }));

  expect(screen.getByText("Release this deposit")).toBeInTheDocument();
  expect(onSelectParty).not.toHaveBeenCalled();
});

test("releasing (refund) posts the expected wire body and closes the sheet", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const post = vi.fn().mockResolvedValue({ depositId: "dep1", status: "released", heldMinor: "0" });
  renderWithProviders(
    <DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} today={today} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Release" }));
  await user.click(screen.getByRole("button", { name: "Refund the deposit" }));

  expect(post).toHaveBeenCalledWith("/api/deposit/dep1/release", {
    action: "refund",
    occurredOn: today,
  });
  await waitFor(() => {
    expect(screen.queryByText("Release this deposit")).not.toBeInTheDocument();
  });
});

test("retain — the amount is required before the sheet lets it submit", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const post = vi.fn();
  renderWithProviders(
    <DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} today={today} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Release" }));
  await user.click(screen.getByRole("button", { name: "Retain" }));
  await user.click(screen.getByRole("button", { name: "Retain this amount" }));

  expect(await screen.findByText("Amount to retain is required")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

/**
 * GAP-232: retaining part leaves the rest held, so after the sheet closes the
 * row must still be on this list showing what is left, with its own Release
 * button to pay the rest back — and the sheet says so before you submit.
 */
test("GAP-232 — after retaining part, the row stays on the list with what is left, still releasable", async () => {
  const user = userEvent.setup();
  let rows: DepositReleaseRow[] = [row];
  const get = vi.fn().mockImplementation(() => Promise.resolve(rows));
  const post = vi.fn().mockImplementation(() => {
    rows = [{ ...row, heldMinor: "15000" }];
    return Promise.resolve({ depositId: "dep1", status: "hold_window", heldMinor: "15000" });
  });
  renderWithProviders(
    <DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} today={today} />,
    { get, post },
  );

  await user.click(await screen.findByRole("button", { name: "Release" }));
  await user.click(screen.getByRole("button", { name: "Retain" }));
  expect(
    screen.getByText("Anything you don't retain stays held, and stays on this list to refund."),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Enter amount to retain" }));
  // Rs 50 of the Rs 200 held — the pad builds minor units from the right.
  for (const key of ["5", "0", "0", "0"]) {
    await user.click(screen.getByRole("button", { name: key }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Retain this amount" }));
  expect(post).toHaveBeenCalledWith("/api/deposit/dep1/release", {
    action: "retain",
    amountMinor: "5000",
    occurredOn: today,
  });

  await waitFor(() => {
    expect(screen.queryByText("Release this deposit")).not.toBeInTheDocument();
  });
  expect(await screen.findByText("Rs 150")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Release" })).toBeInTheDocument();
});

/**
 * Second-round review of GAP-232 (4c): early release is allowed (the owner,
 * 13 Sept 2026), so a deposit on hold whose date has not come must be
 * reachable here too — in its own group, below the due ones, with the same
 * Release action.
 */
test("deposits on hold but not yet due are listed in their own group, still releasable", async () => {
  const user = userEvent.setup();
  const upcoming: DepositReleaseRow = {
    ...row,
    depositId: "dep2",
    partyName: "Silva Cabs",
    holdReleaseDate: "2026-10-01",
    heldMinor: "30000",
  };
  const get = vi.fn().mockResolvedValue([row, upcoming]);
  const post = vi.fn().mockResolvedValue({ depositId: "dep2", status: "released", heldMinor: "0" });
  renderWithProviders(
    <DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} today={today} />,
    { get, post },
  );

  expect(await screen.findByText("On hold, not due yet")).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith("/api/home/deposit-releases?include=upcoming");
  expect(screen.getByText("Due back 1 Oct")).toBeInTheDocument();
  const [, upcomingRelease] = screen.getAllByRole("button", { name: "Release" });
  expect(screen.getAllByRole("button", { name: "Release" })).toHaveLength(2);
  if (upcomingRelease === undefined) throw new Error("no Release button on the upcoming row");

  await user.click(upcomingRelease);
  await user.click(screen.getByRole("button", { name: "Refund the deposit" }));
  expect(post).toHaveBeenCalledWith("/api/deposit/dep2/release", {
    action: "refund",
    occurredOn: today,
  });
});
