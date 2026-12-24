import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { expectIdentityReadsInvalidated, seedIdentityReads } from "../../test/identityReads.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { EditVehicleSheet } from "./EditVehicleSheet.js";

const vehicle: VehicleResponse = {
  id: "v1",
  registration: "NB-1243",
  vehicleType: "Car",
  lifecycle: "active",
  arrangement: "A",
  serviceIntervalKm: null,
};

function renderSheet(subject: VehicleResponse, patch = vi.fn().mockResolvedValue(subject)) {
  renderWithProviders(<EditVehicleSheet open onOpenChange={vi.fn()} vehicle={subject} />, {
    patch,
  });
  return patch;
}

test("prefilled; a corrected registration alone is sent, by PATCH", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(vehicle);

  const registration = screen.getByLabelText("Registration");
  expect(registration).toHaveValue("NB-1243");
  expect(screen.getByLabelText("Vehicle type")).toHaveValue("Car");

  await user.clear(registration);
  await user.type(registration, "NB-1234");
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/vehicle/v1", { registration: "NB-1234" }),
  );
});

test("a changed type alone is sent", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(vehicle);

  await user.selectOptions(screen.getByLabelText("Vehicle type"), "Van");
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/vehicle/v1", { vehicleType: "Van" }),
  );
});

test("a legacy type spelling is shown as itself and never silently sent as a change", async () => {
  const user = userEvent.setup();
  const patch = renderSheet({ ...vehicle, vehicleType: "car" });

  expect(screen.getByLabelText("Vehicle type")).toHaveValue("car");
  await user.clear(screen.getByLabelText("Registration"));
  await user.type(screen.getByLabelText("Registration"), "NB-1234");
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/vehicle/v1", { registration: "NB-1234" }),
  );
});

test("a blank registration is refused, nothing sent", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(vehicle);

  await user.clear(screen.getByLabelText("Registration"));
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  expect(await screen.findByText("Registration is required")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

test("a duplicate registration's refusal is shown in the server's words", async () => {
  const user = userEvent.setup();
  const patch = vi
    .fn()
    .mockRejectedValue(new Error("Another vehicle in this business already has that registration"));
  renderSheet(vehicle, patch);

  await user.clear(screen.getByLabelText("Registration"));
  await user.type(screen.getByLabelText("Registration"), "TAKEN-1");
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  expect(await screen.findByText(/already has that registration/)).toBeInTheDocument();
});

test("nothing changed — no request", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(vehicle);

  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  expect(await screen.findByText("Nothing has changed yet.")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

test("GAP-239: a save invalidates every read that shows the vehicle's registration", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue(vehicle);
  const { queryClient } = renderWithProviders(
    <EditVehicleSheet open onOpenChange={vi.fn()} vehicle={vehicle} />,
    { patch },
  );
  seedIdentityReads(queryClient);

  const registration = screen.getByLabelText("Registration");
  await user.clear(registration);
  await user.type(registration, "NEW-0001");
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  await vi.waitFor(() => expect(patch).toHaveBeenCalled());
  await vi.waitFor(() => expectIdentityReadsInvalidated(queryClient));
});

test("GAP-239: a registration of only a hyphen is refused on the field, in words, and nothing is sent", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue(vehicle);
  renderWithProviders(<EditVehicleSheet open onOpenChange={vi.fn()} vehicle={vehicle} />, {
    patch,
  });

  const registration = screen.getByLabelText("Registration");
  await user.clear(registration);
  await user.type(registration, "-");
  await user.click(screen.getByRole("button", { name: "Save vehicle details" }));

  expect(
    await screen.findByText("A registration needs at least one letter or number"),
  ).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});
