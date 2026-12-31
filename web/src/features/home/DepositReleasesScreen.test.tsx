import { addDays, businessToday } from "@fleetsettle/shared";
import type { DepositReleaseRow } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { withRequestKey } from "../../test/requestKey.js";
import { DepositReleasesScreen } from "./DepositReleasesScreen.js";

// Third-round review: the screen reads today itself (recomputed on render),
// so the fixtures are relative to the real business date.
const today = businessToday();

function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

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
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={onSelectParty} />, {
    get,
  });

  await user.click(await screen.findByText("Perera Tours"));
  expect(onSelectParty).toHaveBeenCalledWith("customer", "c1");
});

test("the Release button opens the release sheet, not the party", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const onSelectParty = vi.fn();
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={onSelectParty} />, {
    get,
  });

  await user.click(await screen.findByRole("button", { name: "Release" }));

  expect(screen.getByText("Release this deposit")).toBeInTheDocument();
  expect(onSelectParty).not.toHaveBeenCalled();
});

test("releasing (refund) posts the expected wire body and closes the sheet", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const post = vi.fn().mockResolvedValue({ depositId: "dep1", status: "released", heldMinor: "0" });
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} />, {
    get,
    post,
  });

  await user.click(await screen.findByRole("button", { name: "Release" }));
  await user.click(screen.getByRole("button", { name: "Refund the deposit" }));

  expect(post).toHaveBeenCalledWith(
    "/api/deposit/dep1/release",
    withRequestKey({
      action: "refund",
      occurredOn: today,
    }),
  );
  await waitFor(() => {
    expect(screen.queryByText("Release this deposit")).not.toBeInTheDocument();
  });
});

test("retain — the amount is required before the sheet lets it submit", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([row]);
  const post = vi.fn();
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} />, {
    get,
    post,
  });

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
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} />, {
    get,
    post,
  });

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
  expect(post).toHaveBeenCalledWith(
    "/api/deposit/dep1/release",
    withRequestKey({
      action: "retain",
      amountMinor: "5000",
      occurredOn: today,
    }),
  );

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
    holdReleaseDate: addDays(today, 18),
    heldMinor: "30000",
  };
  const get = vi.fn().mockResolvedValue([row, upcoming]);
  const post = vi.fn().mockResolvedValue({ depositId: "dep2", status: "released", heldMinor: "0" });
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} />, {
    get,
    post,
  });

  expect(await screen.findByText("On hold, not due yet")).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith("/api/home/deposit-releases?include=upcoming");
  expect(screen.getByText(`Due back ${shortDate(addDays(today, 18))}`)).toBeInTheDocument();
  const [, upcomingRelease] = screen.getAllByRole("button", { name: "Release" });
  expect(screen.getAllByRole("button", { name: "Release" })).toHaveLength(2);
  if (upcomingRelease === undefined) throw new Error("no Release button on the upcoming row");

  await user.click(upcomingRelease);
  await user.click(screen.getByRole("button", { name: "Refund the deposit" }));
  expect(post).toHaveBeenCalledWith(
    "/api/deposit/dep2/release",
    withRequestKey({
      action: "refund",
      occurredOn: today,
    }),
  );
});

/**
 * Third-round review of GAP-232: the list is grouped by *today's* business
 * date, recomputed on render, never one fixed when the app was opened — a
 * session left open past midnight must show a deposit that has just come due
 * as due. The screen takes no date from outside any more; a deposit due today is due.
 */
test("a deposit whose release date is today is due — the screen reads today itself", async () => {
  const realToday = businessToday();
  const dueToday: DepositReleaseRow = { ...row, holdReleaseDate: realToday };
  const get = vi.fn().mockResolvedValue([dueToday]);
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} />, { get });

  expect(await screen.findByText("Due")).toBeInTheDocument();
  expect(screen.queryByText("On hold, not due yet")).not.toBeInTheDocument();
  // The date on a due row is the release date, and says so.
  expect(screen.getByText(`Due back since ${shortDate(realToday)}`)).toBeInTheDocument();
});

/** Third-round review: with only not-yet-due deposits, the empty line must stay true beside the group below it. */
test("nothing due yet beside an upcoming group says nothing is due yet, not that there is nothing to release", async () => {
  const upcoming: DepositReleaseRow = { ...row, holdReleaseDate: addDays(businessToday(), 10) };
  const get = vi.fn().mockResolvedValue([upcoming]);
  renderWithProviders(<DepositReleasesScreen onBack={vi.fn()} onSelectParty={vi.fn()} />, { get });

  expect(await screen.findByText("On hold, not due yet")).toBeInTheDocument();
  expect(screen.getByText("Nothing due back yet")).toBeInTheDocument();
  expect(screen.queryByText("Nothing to release")).not.toBeInTheDocument();
});
