import { asBusinessDate } from "@fleetsettle/shared";
import type { ExpenseResponse, VehicleResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ApiClient } from "../../lib/api.js";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { FuelFillSheet } from "./FuelFillSheet.js";

// PhotoCapture's own boundary mock (PhotoCapture.test.tsx) — createImageBitmap/
// OffscreenCanvas/Worker don't exist under jsdom.
vi.mock("../../lib/photo-pipeline.js", () => ({
  encodeWithWorkerTimeout: vi.fn((_file: File) =>
    Promise.resolve({ blob: new Blob(["fake"], { type: "image/jpeg" }), flagged: false }),
  ),
}));

const today = asBusinessDate("2026-08-04");

const vehicles: VehicleResponse[] = [
  {
    id: "v1",
    registration: "NC-1234",
    vehicleType: "bus",
    lifecycle: "active",
    serviceIntervalKm: null,
    arrangement: "B",
  },
];

const created: ExpenseResponse = {
  id: "e1",
  vehicleId: "v1",
  tripId: null,
  incidentId: null,
  category: "fuel",
  amountMinor: "500",
  spentOn: "2026-08-04",
  borneBy: "driver",
  borneByDriverId: "d1",
  borneByCustomerId: null,
  paidByUserId: "u1",
  litres: null,
  note: null,
  odometerReadingId: null,
  odometerReadingKm: null,
  odometerReadingSource: null,
  replacesId: null,
};

/**
 * Every test below renders the same sheet, open, with nothing but its own
 * mocks differing — extracted once all six call sites turned out to be
 * otherwise identical (SonarCloud's new-code duplication gate, the same
 * setupDriverFixture/setupClosableLease precedent this repo already uses
 * for a test file's own repeated setup).
 */
function renderSheet(onRecorded: (expense: ExpenseResponse) => void, api: Partial<ApiClient>) {
  return renderWithProviders(
    <FuelFillSheet open onOpenChange={() => {}} today={today} onRecorded={onRecorded} />,
    api,
  );
}

test("pre-fills the first vehicle (U-3) and saves with vehicle + amount alone — litres stays optional (W-20)", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const post = vi.fn().mockResolvedValue(created);
  const onRecorded = vi.fn();
  renderSheet(onRecorded, { get, post });

  expect(await screen.findByRole("button", { name: "Vehicle: NC-1234" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Log fuel fill" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/expense", {
      vehicleId: "v1",
      category: "fuel",
      amountMinor: "5",
      spentOn: today,
      requestKey: expect.any(String) as string,
    }),
  );
  expect(onRecorded).toHaveBeenCalledWith(created);
});

test("GAP-101: a failed vehicle-list read shows a notice on the ten-second flow, never a blank picker with no explanation", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  const post = vi.fn().mockResolvedValue(created);
  renderSheet(vi.fn(), { get, post });

  expect(
    await screen.findByText("Something went wrong loading the vehicle list."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Choose vehicle" })).toBeInTheDocument();
});

test("litres, when given, reaches the request as a plain number, never money", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const post = vi.fn().mockResolvedValue(created);
  renderSheet(vi.fn(), { get, post });

  await screen.findByRole("button", { name: "Vehicle: NC-1234" });
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await user.click(screen.getByRole("button", { name: "More" }));
  await user.type(screen.getByLabelText("Litres"), "12.5");
  await user.click(screen.getByRole("button", { name: "Log fuel fill" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/expense", expect.objectContaining({ litres: 12.5 })),
  );
});

test("GAP-216: an odometer reading and its source reach the request together", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const post = vi.fn().mockResolvedValue(created);
  renderSheet(vi.fn(), { get, post });

  await screen.findByRole("button", { name: "Vehicle: NC-1234" });
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await user.click(screen.getByRole("button", { name: "More" }));
  await user.type(screen.getByLabelText("Odometer reading (km) (optional)"), "80500");
  await user.click(screen.getByRole("button", { name: "Photo" }));
  await user.click(screen.getByRole("button", { name: "Log fuel fill" }));

  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/expense",
      expect.objectContaining({ odometerReadingKm: 80500, odometerSource: "photo" }),
    ),
  );
});

test("GAP-216: a reading with no source picked blocks save, and says why", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const post = vi.fn().mockResolvedValue(created);
  renderSheet(vi.fn(), { get, post });

  await screen.findByRole("button", { name: "Vehicle: NC-1234" });
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await user.click(screen.getByRole("button", { name: "More" }));
  await user.type(screen.getByLabelText("Odometer reading (km) (optional)"), "80500");

  expect(screen.getByRole("button", { name: "Log fuel fill" })).toBeDisabled();
  expect(screen.getByText("Choose how this reading was taken")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

/**
 * Copilot review, PR #180: `Number.parseInt("80500.5", 10)` returns `80500`
 * with no error — silently storing a reading different from what was
 * actually typed, since the wire schema only checks the parsed result is a
 * nonnegative integer, which a truncated value already is. Blocked locally
 * instead, before it ever reaches `parseInt`.
 */
test("GAP-216/Copilot review: a non-integer reading blocks save rather than silently truncating", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const post = vi.fn().mockResolvedValue(created);
  renderSheet(vi.fn(), { get, post });

  await screen.findByRole("button", { name: "Vehicle: NC-1234" });
  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await user.click(screen.getByRole("button", { name: "More" }));
  await user.type(screen.getByLabelText("Odometer reading (km) (optional)"), "80500.5");
  await user.click(screen.getByRole("button", { name: "Photo" }));

  expect(screen.getByRole("button", { name: "Log fuel fill" })).toBeDisabled();
  expect(screen.getByText("Enter a whole number of kilometres")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

test("a photo captured before Save uploads after the expense exists, tagged with its own id (UI §6.3: the record saves first)", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(vehicles);
  const post = vi.fn().mockResolvedValue(created);
  const postBinary = vi.fn().mockResolvedValue({ id: "att-1" });
  renderSheet(vi.fn(), { get, post, postBinary });

  await screen.findByRole("button", { name: "Vehicle: NC-1234" });
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.upload(
    screen.getByLabelText("Add a photo file input"),
    new File(["fake"], "receipt.jpg", { type: "image/jpeg" }),
  );
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "Add a photo" })).toBeInTheDocument(),
  );

  await user.click(screen.getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: "Log fuel fill" }));

  await vi.waitFor(() => expect(postBinary).toHaveBeenCalled());
  const [path] = postBinary.mock.calls[0] as [string, Blob, string];
  expect(path).toContain("kind=expense_receipt");
  expect(path).toContain("subjectType=expense");
  expect(path).toContain(`subjectId=${created.id}`);
});

test("GAP-264: an archived vehicle first in the list is neither pre-filled nor offered", async () => {
  const user = userEvent.setup();
  const get = vi
    .fn()
    .mockResolvedValue([
      { ...vehicles[0], id: "v0", registration: "CAB-0001", lifecycle: "archived" },
      ...vehicles,
    ]);
  renderSheet(vi.fn(), { get });

  await user.click(await screen.findByRole("button", { name: "Vehicle: NC-1234" }));
  expect(await screen.findByRole("button", { name: "NC-1234" })).toBeInTheDocument();
  expect(screen.queryByText("CAB-0001")).not.toBeInTheDocument();
});

test("GAP-264: with only archived vehicles nothing is chosen, so nothing can be saved", async () => {
  const get = vi.fn().mockResolvedValue([{ ...vehicles[0], lifecycle: "archived" }]);
  renderSheet(vi.fn(), { get });

  await vi.waitFor(() => expect(get).toHaveBeenCalled());
  expect(await screen.findByRole("button", { name: "Choose vehicle" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Log fuel fill" })).toBeDisabled();
});

test("GAP-274: another try after no answer carries the same key, and the button waits for the first", async () => {
  const user = userEvent.setup();
  let fail: (err: Error) => void = () => undefined;
  const post = vi.fn(
    () =>
      new Promise<never>((_resolve, reject) => {
        fail = reject;
      }),
  );
  renderSheet(vi.fn(), { get: vi.fn().mockResolvedValue(vehicles), post });

  await user.click(await screen.findByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  const save = screen.getByRole("button", { name: "Log fuel fill" });
  await user.click(save);
  await vi.waitFor(() => expect(save).toBeDisabled());
  fail(new Error("network"));
  await vi.waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));

  const calls = post.mock.calls as unknown as [string, { requestKey: string }][];
  const [first, second] = calls.map(([, body]) => body.requestKey);
  expect(first).toEqual(expect.any(String));
  expect(second).toBe(first);
});
