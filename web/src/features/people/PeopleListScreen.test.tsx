import type { CustomerResponse, DriverResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ListDetail } from "../../design/primitives/ListDetail.js";
import { ApiError } from "../../lib/api.js";
import { WIDE_QUERY } from "../../lib/useIsWide.js";
import { mockMatchMedia } from "../../test/mockMatchMedia.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { PeopleListScreen, type SelectedPerson } from "./PeopleListScreen.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const drivers: DriverResponse[] = [
  {
    id: "d1",
    name: "Sunil Perera",
    mobile: "0771234567",
    driverDayFeeMinor: null,
    driverTripFeeMinor: null,
    licenceExpiry: null,
  },
];
const customers: CustomerResponse[] = [
  {
    id: "c1",
    customerType: "organisation",
    name: "Perera Transport",
    nic: null,
    registrationNo: "PV123",
    contactPerson: null,
    mobile: null,
    address: null,
  },
];

function get<T>(path: string): Promise<T> {
  if (path === "/api/driver") return Promise.resolve(drivers as T);
  if (path === "/api/customer") return Promise.resolve(customers as T);
  throw new Error(`unexpected path: ${path}`);
}

test("lists drivers and customers in their own sections with counts", async () => {
  renderWithProviders(<PeopleListScreen onSelectDriver={vi.fn()} onSelectCustomer={vi.fn()} />, {
    get,
  });

  expect(await screen.findByText("Drivers · 1")).toBeInTheDocument();
  expect(screen.getByText("Sunil Perera")).toBeInTheDocument();
  expect(screen.getByText("Customers · 1")).toBeInTheDocument();
  expect(screen.getByText("Perera Transport")).toBeInTheDocument();
});

test("GAP-101: a failed driver read shows a failure notice, never a false 'Drivers · 0' — the customers section is unaffected", async () => {
  const failingGet = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/driver") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/customer") return Promise.resolve(customers);
    throw new Error(`unexpected path: ${path}`);
  });
  renderWithProviders(<PeopleListScreen onSelectDriver={vi.fn()} onSelectCustomer={vi.fn()} />, {
    get: failingGet,
  });

  expect(await screen.findByText("Something went wrong loading drivers.")).toBeInTheDocument();
  expect(screen.queryByText(/Drivers ·/)).not.toBeInTheDocument();
  expect(screen.getByText("Customers · 1")).toBeInTheDocument();
  expect(screen.getByText("Perera Transport")).toBeInTheDocument();
});

test("GAP-128: a driver read still in flight shows a loading notice, never a false 'Drivers · 0' — the customers section is unaffected", async () => {
  let resolveDrivers: ((value: DriverResponse[]) => void) | undefined;
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/driver") {
      return new Promise<DriverResponse[]>((resolve) => {
        resolveDrivers = resolve;
      });
    }
    if (path === "/api/customer") return Promise.resolve(customers);
    throw new Error(`unexpected path: ${path}`);
  });
  renderWithProviders(<PeopleListScreen onSelectDriver={vi.fn()} onSelectCustomer={vi.fn()} />, {
    get,
  });

  expect(await screen.findByText("Customers · 1")).toBeInTheDocument();
  expect(screen.getAllByText("Loading…")).toHaveLength(1);
  expect(screen.queryByText(/Drivers ·/)).not.toBeInTheDocument();

  resolveDrivers?.(drivers);

  expect(await screen.findByText("Drivers · 1")).toBeInTheDocument();
});

test("selecting a driver or a customer reports it, never a route change", async () => {
  const user = userEvent.setup();
  const onSelectDriver = vi.fn();
  const onSelectCustomer = vi.fn();
  renderWithProviders(
    <PeopleListScreen onSelectDriver={onSelectDriver} onSelectCustomer={onSelectCustomer} />,
    { get },
  );

  await user.click(await screen.findByText("Sunil Perera"));
  expect(onSelectDriver).toHaveBeenCalledWith(drivers[0]);

  await user.click(screen.getByText("Perera Transport"));
  expect(onSelectCustomer).toHaveBeenCalledWith(customers[0]);
});

test("Add opens the quick-add action sheet, offering both kinds — fuel is always first in spirit, add is always the same order here", async () => {
  const user = userEvent.setup();
  renderWithProviders(<PeopleListScreen onSelectDriver={vi.fn()} onSelectCustomer={vi.fn()} />, {
    get,
  });

  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByRole("button", { name: "Add a driver" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add a customer" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Add a driver" }));
  expect(screen.getByLabelText("Name")).toBeInTheDocument();
});

/** Beside a detail, as `PeopleLayout` renders it. */
function InPane({ selected }: { selected: SelectedPerson | null }) {
  return (
    <ListDetail
      listLabel="People"
      list={
        <PeopleListScreen selected={selected} onSelectDriver={vi.fn()} onSelectCustomer={vi.fn()} />
      }
      selectedKey={selected?.id ?? null}
      detail={<p>Detail</p>}
      detailLabel="Details"
      emptyMessage="Choose."
    />
  );
}

const fiveDrivers = ["d1", "d2", "d3", "d4", "d5"].map((id) => ({
  ...(drivers[0] as DriverResponse),
  id,
  name: `Driver ${id}`,
}));

test("beside a detail every row is listed, and the open one is marked and brought into view", async () => {
  mockMatchMedia(WIDE_QUERY);
  const scrolledTo: Element[] = [];
  // jsdom has no layout, so it has no scrollIntoView either.
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolledTo.push(this);
  };
  renderWithProviders(<InPane selected={{ kind: "driver", id: "d5" }} />, {
    get: <T,>(path: string) =>
      path === "/api/driver" ? Promise.resolve(fiveDrivers as T) : get<T>(path),
  });

  const open = await screen.findByRole("button", { name: /Driver d5/ });
  expect(open).toHaveAttribute("aria-current", "true");
  expect(document.querySelectorAll("[aria-current]")).toHaveLength(1);
  expect(scrolledTo).toEqual([open]);
  expect(screen.queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
});

test("a sheet left open on the list closes when the person beside it changes", async () => {
  mockMatchMedia(WIDE_QUERY);
  const user = userEvent.setup();
  const { rerender } = renderWithProviders(<InPane selected={null} />, { get });
  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByRole("button", { name: "Add a driver" })).toBeInTheDocument();
  rerender(<InPane selected={{ kind: "customer", id: "gone" }} />);
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Add a driver" })).not.toBeInTheDocument(),
  );
});
