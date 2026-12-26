import { asBusinessDate } from "@fleetsettle/shared";
import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ListDetail } from "../../design/primitives/ListDetail.js";
import { ApiError } from "../../lib/api.js";
import { WIDE_QUERY } from "../../lib/useIsWide.js";
import { mockMatchMedia } from "../../test/mockMatchMedia.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { VehicleListScreen } from "./VehicleListScreen.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const today = asBusinessDate("2026-07-30");

const vehicles: VehicleResponse[] = [
  {
    id: "v1",
    registration: "CAB-1234",
    vehicleType: "Bus",
    lifecycle: "active",
    serviceIntervalKm: null,
    arrangement: "B",
  },
  {
    id: "v2",
    registration: "CAR-5678",
    vehicleType: "Car",
    lifecycle: "active",
    serviceIntervalKm: null,
    arrangement: "A",
  },
];

test("lists every vehicle with its arrangement label", async () => {
  const get = vi.fn().mockResolvedValue(vehicles);
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

  expect(await screen.findByText("CAB-1234")).toBeInTheDocument();
  expect(screen.getByText("CAR-5678")).toBeInTheDocument();
  expect(screen.getByText("Daily lease")).toBeInTheDocument();
  expect(screen.getByText("Lease out")).toBeInTheDocument();
});

test("the arrangement label renders as a coloured Badge, not plain text (UI-LF-04)", async () => {
  const get = vi.fn().mockResolvedValue(vehicles);
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

  const badge = await screen.findByText("Daily lease");
  expect(badge.className).toContain("bg-good/15");
});

test.each([
  { lifecycle: "archived", word: "Archived" },
  { lifecycle: "disposed", word: "Disposed" },
] as const)(
  "GAP-258: a vehicle that is $lifecycle says so on its row, beside its arrangement, in its place in the list",
  async ({ lifecycle, word }) => {
    const [first, second] = vehicles as [VehicleResponse, VehicleResponse];
    const get = vi.fn().mockResolvedValue([{ ...first, lifecycle }, second]);
    renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

    // jsdom has no layout, so it joins neighbouring badges; e2e reads the spaced name.
    const row = await screen.findByRole("button", {
      name: new RegExp(`^CAB-1234 Bus Daily lease ?${word}$`),
    });
    expect(within(row).getByText(word)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")[0]).toContainElement(row);
    expect(screen.getAllByText(word)).toHaveLength(1);
  },
);

test("GAP-258: an active vehicle's row carries no state word", async () => {
  const get = vi.fn().mockResolvedValue(vehicles);
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

  expect(await screen.findByRole("button", { name: "CAB-1234 Bus Daily lease" })).toBeVisible();
  expect(screen.queryByText(/^(Active|Archived|Disposed)$/)).not.toBeInTheDocument();
});

test("tapping a row reports that vehicle, not a route change", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const onSelectVehicle = vi.fn();
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={onSelectVehicle} />, {
    get,
  });

  await user.click(await screen.findByText("CAB-1234"));
  expect(onSelectVehicle).toHaveBeenCalledWith(vehicles[0]);
});

test("an empty fleet is a real, good state, not a blank screen", async () => {
  const get = vi.fn().mockResolvedValue([]);
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

  expect(await screen.findByText("No vehicles yet.")).toBeInTheDocument();
});

test("GAP-101: a failed read shows a failure notice, never a false 'No vehicles yet.'", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

  expect(
    await screen.findByText("Something went wrong loading the vehicle list."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No vehicles yet.")).not.toBeInTheDocument();
});

test("Add a vehicle opens the create-vehicle sheet", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue([]);
  renderWithProviders(<VehicleListScreen today={today} onSelectVehicle={vi.fn()} />, { get });

  await user.click(screen.getByRole("button", { name: "Add a vehicle" }));
  expect(screen.getByLabelText("Registration")).toBeInTheDocument();
});

/** The list as `VehiclesLayout` renders it on a wide window. */
function BesideDetail({ selectedId }: { selectedId: string | null }) {
  return (
    <ListDetail
      listLabel="Vehicles"
      list={<VehicleListScreen today={today} selectedId={selectedId} onSelectVehicle={vi.fn()} />}
      selectedKey={selectedId}
      detail={<p>Detail</p>}
      detailLabel="Vehicle details"
      emptyMessage="Choose."
    />
  );
}

test("beside a detail the open vehicle alone is marked, scrolled to, and still names its arrangement", async () => {
  mockMatchMedia(WIDE_QUERY);
  // jsdom has no layout, so it has no scrollIntoView either.
  const scrollTo = vi.fn();
  Element.prototype.scrollIntoView = scrollTo;
  renderWithProviders(<BesideDetail selectedId="v2" />, {
    get: vi.fn().mockResolvedValue(vehicles),
  });

  const row = await screen.findByRole("button", { name: /CAR-5678/ });
  expect(row).toHaveAttribute("aria-current", "true");
  expect(within(row).getByText("Lease out")).toBeInTheDocument();
  expect(document.querySelectorAll("[aria-current]")).toHaveLength(1);
  expect(scrollTo.mock.contexts).toEqual([row]);
});

test("the Add sheet closes when the vehicle beside the list changes", async () => {
  mockMatchMedia(WIDE_QUERY);
  const user = userEvent.setup();
  const { rerender } = renderWithProviders(<BesideDetail selectedId={null} />, {
    get: vi.fn().mockResolvedValue([]),
  });
  await user.click(screen.getByRole("button", { name: "Add a vehicle" }));
  await user.type(screen.getByLabelText("Registration"), "WP");
  rerender(<BesideDetail selectedId="gone" />);
  await waitFor(() => expect(screen.queryByLabelText("Registration")).not.toBeInTheDocument());
});
