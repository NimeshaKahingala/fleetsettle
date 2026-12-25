import type { AttachmentResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ConditionPhotos } from "./ConditionPhotos.js";

const handover: AttachmentResponse = {
  id: "att-h",
  kind: "condition_handover",
  subjectType: "lease",
  subjectId: "l1",
  contentType: "image/jpeg",
  sizeBytes: 4,
  uploadedAt: "2026-07-01T00:00:00.000Z",
};

const returnPhoto: AttachmentResponse = {
  ...handover,
  id: "att-r",
  kind: "condition_return",
};

function freshBlob() {
  return { blob: new Blob(["fake"], { type: "image/jpeg" }), contentType: "image/jpeg" };
}

test("shows the empty text — not an error — when the read succeeds and finds no photos of this kind (W-56)", async () => {
  const get = vi.fn().mockResolvedValue([returnPhoto]); // a return set, but none at handover
  renderWithProviders(
    <ConditionPhotos leaseId="l1" kind="condition_handover" emptyText="No handover photos." />,
    { get },
  );

  expect(await screen.findByText("No handover photos.")).toBeInTheDocument();
});

test("a failed read degrades to its own notice, never to 'no photos' (W-56)", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(
    <ConditionPhotos leaseId="l1" kind="condition_handover" emptyText="No handover photos." />,
    { get },
  );

  expect(await screen.findByText("Something went wrong loading these photos.")).toBeInTheDocument();
  expect(screen.queryByText("No handover photos.")).not.toBeInTheDocument();
});

test("renders only the photos of its own kind, each fetched through the Worker", async () => {
  const get = vi.fn().mockResolvedValue([handover, returnPhoto]);
  const getBlob = vi.fn().mockResolvedValue(freshBlob());
  renderWithProviders(
    <ConditionPhotos leaseId="l1" kind="condition_handover" emptyText="No handover photos." />,
    { get, getBlob },
  );

  // The one handover thumbnail loads; the return photo is filtered out, so
  // its bytes are never fetched.
  await waitFor(() => expect(getBlob).toHaveBeenCalledWith("/api/attachment/att-h"));
  expect(getBlob).not.toHaveBeenCalledWith("/api/attachment/att-r");
  expect(await screen.findByRole("button", { name: "Photo 1 of 1" })).toBeInTheDocument();
});
