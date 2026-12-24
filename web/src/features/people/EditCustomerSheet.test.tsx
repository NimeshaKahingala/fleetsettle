import type { CustomerResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { expectIdentityReadsInvalidated, seedIdentityReads } from "../../test/identityReads.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { EditCustomerSheet } from "./EditCustomerSheet.js";

const person: CustomerResponse = {
  id: "c1",
  customerType: "person",
  name: "Nimal Fernado",
  nic: "851234567V",
  registrationNo: null,
  contactPerson: null,
  mobile: null,
  address: null,
  archivedAt: null,
};

const organisation: CustomerResponse = {
  id: "c2",
  customerType: "organisation",
  name: "Lanka Tours",
  nic: null,
  registrationNo: "PV-0001",
  contactPerson: "Ruwan",
  mobile: "0112345678",
  address: null,
  archivedAt: null,
};

function renderSheet(customer: CustomerResponse, patch = vi.fn().mockResolvedValue(customer)) {
  renderWithProviders(<EditCustomerSheet open onOpenChange={vi.fn()} customer={customer} />, {
    patch,
  });
  return patch;
}

test("a person — prefilled, and only the corrected name and NIC plus a new address are sent", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(person);

  expect(screen.getByLabelText("Name")).toHaveValue("Nimal Fernado");
  expect(screen.getByLabelText("NIC (optional)")).toHaveValue("851234567V");
  expect(screen.queryByLabelText("Registration number")).toBeNull();

  await user.clear(screen.getByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Nimal Fernando");
  await user.clear(screen.getByLabelText("NIC (optional)"));
  await user.type(screen.getByLabelText("NIC (optional)"), "851234568V");
  await user.type(screen.getByLabelText("Address (optional)"), "12 Galle Road");
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/customer/c1", {
      name: "Nimal Fernando",
      nic: "851234568V",
      address: "12 Galle Road",
    }),
  );
});

test("a person left with neither NIC nor mobile is refused on the field, nothing sent", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(person);

  await user.clear(screen.getByLabelText("NIC (optional)"));
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  expect(await screen.findByText(/needs an NIC or a mobile number/)).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

test("swapping NIC for a mobile in one edit sends both — the null and the new number", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(person);

  await user.clear(screen.getByLabelText("NIC (optional)"));
  await user.type(screen.getByLabelText("Mobile (optional)"), "0771234567");
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/customer/c1", { mobile: "0771234567", nic: null }),
  );
});

test("an organisation — registration number and a cleared contact person; never an NIC", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(organisation);

  expect(screen.queryByLabelText("NIC (optional)")).toBeNull();
  await user.clear(screen.getByLabelText("Registration number"));
  await user.type(screen.getByLabelText("Registration number"), "PV-1000");
  await user.clear(screen.getByLabelText("Contact person (optional)"));
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  await vi.waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/api/customer/c2", {
      registrationNo: "PV-1000",
      contactPerson: null,
    }),
  );
});

test("an organisation's registration number cannot be blanked", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(organisation);

  await user.clear(screen.getByLabelText("Registration number"));
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  expect(await screen.findByText("Registration number is required")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

test("nothing changed — no request", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(organisation);

  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  expect(await screen.findByText("Nothing has changed yet.")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
});

/** GAP-239 review: an over-long contact person or address blocked Save with no word on screen. */
test("an over-long contact person or address is refused on the field, in words, and nothing is sent", async () => {
  const user = userEvent.setup();
  const patch = renderSheet(organisation);

  await user.clear(screen.getByLabelText("Contact person (optional)"));
  await user.click(screen.getByLabelText("Contact person (optional)"));
  await user.paste("R".repeat(201));
  await user.click(screen.getByLabelText("Address (optional)"));
  await user.paste("A".repeat(501));
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  expect(
    await screen.findByText("Contact person is too long — 200 characters at most"),
  ).toBeInTheDocument();
  expect(screen.getByText("Address is too long — 500 characters at most")).toBeInTheDocument();
  expect(screen.getByLabelText("Address (optional)")).toHaveAttribute("aria-invalid", "true");
  expect(patch).not.toHaveBeenCalled();
});

test("GAP-239: a save invalidates every read that shows the customer's name or number", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue(person);
  const { queryClient } = renderWithProviders(
    <EditCustomerSheet open onOpenChange={vi.fn()} customer={person} />,
    { patch },
  );
  seedIdentityReads(queryClient);

  await user.clear(screen.getByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Nimal Fernando");
  await user.click(screen.getByRole("button", { name: "Save customer details" }));

  await vi.waitFor(() => expect(patch).toHaveBeenCalled());
  await vi.waitFor(() => expectIdentityReadsInvalidated(queryClient));
});
