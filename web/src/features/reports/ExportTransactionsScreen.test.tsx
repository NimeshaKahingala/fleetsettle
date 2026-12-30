import { asBusinessDate } from "@fleetsettle/shared";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError, createApiClient } from "../../lib/api.js";
import * as saving from "../../lib/saveBlob.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ExportTransactionsScreen } from "./ExportTransactionsScreen.js";

const FROM = asBusinessDate("2026-01-01");
const TO = asBusinessDate("2026-12-31");

test("GAP-18/UC-99: tapping Export CSV fetches the blob through the Worker (bearer token intact) and saves it", async () => {
  const blob = new Blob(["Date,Vehicle,Type,Direction,Amount (Rs),Belongs to\r\n"], {
    type: "text/csv",
  });
  const getBlob = vi.fn().mockResolvedValue({ blob, contentType: "text/csv" });
  renderWithProviders(
    <ExportTransactionsScreen
      from={FROM}
      to={TO}
      today={TO}
      onParamsChange={() => {}}
      onBack={() => {}}
    />,
    { getBlob },
  );

  await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));

  expect(getBlob).toHaveBeenCalledWith(`/api/reports/export?from=${FROM}&to=${TO}`);
  expect(await screen.findByText("Saved to your downloads.")).toBeInTheDocument();
});

test("GAP-270: the saved file is the server's own bytes, its UTF-8 mark there once", async () => {
  const sent = new TextEncoder().encode("\uFEFFDate,Vehicle\r\n2026-03-01,ශ්‍රී 1234\r\n");
  // The real client over a real response: the mark has to survive `getBlob` too.
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(sent, { headers: { "Content-Type": "text/csv; charset=utf-8" } }),
      ),
  );
  const saveBlob = vi.spyOn(saving, "saveBlob").mockImplementation(() => {});
  const client = createApiClient(
    "",
    () => Promise.resolve("token"),
    () => null,
  );
  renderWithProviders(
    <ExportTransactionsScreen
      from={FROM}
      to={TO}
      today={TO}
      onParamsChange={() => {}}
      onBack={() => {}}
    />,
    { getBlob: (path) => client.getBlob(path) },
  );

  await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  await screen.findByText("Saved to your downloads.");

  const [file, name] = saveBlob.mock.calls[0] ?? [];
  expect(name).toBe("fleetsettle-transactions-2026-01-01-to-2026-12-31.csv");
  expect([...new Uint8Array(await (file as Blob).arrayBuffer())]).toEqual([...sent]);
  vi.unstubAllGlobals();
  saveBlob.mockRestore();
});

test("a failed export shows the error, never a silent no-op", async () => {
  const getBlob = vi
    .fn()
    .mockRejectedValue(new ApiError(403, "FORBIDDEN_CAPABILITY", "boom", "req-1"));
  renderWithProviders(
    <ExportTransactionsScreen
      from={FROM}
      to={TO}
      today={TO}
      onParamsChange={() => {}}
      onBack={() => {}}
    />,
    { getBlob },
  );

  await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));

  expect(await screen.findByText("boom")).toBeInTheDocument();
});
