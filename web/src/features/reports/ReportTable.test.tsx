import type { Minor } from "@fleetsettle/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ReportTable, type ReportTableColumn, type ReportTableProps } from "./ReportTable.js";
import { layOutAt } from "./testLayout.js";

interface Row {
  id: string;
  profit: Minor | null;
}

const ROWS: Row[] = [
  { id: "CAB-10", profit: 900n as Minor },
  { id: "CAB-9", profit: null },
  { id: "CAA-1", profit: 1200000n as Minor },
  { id: "NB-1", profit: -5000n as Minor },
];

const COLUMNS: ReportTableColumn<Row>[] = [
  {
    key: "vehicle",
    header: "Vehicle",
    render: (row) => row.id,
    sort: (row) => ({ kind: "text", value: row.id }),
  },
  {
    key: "profit",
    header: "Profit",
    align: "end",
    money: (row) => row.profit,
    unavailable: "no closing odometer",
  },
];

function renderTable(props: Partial<ReportTableProps<Row>> = {}) {
  return render(
    <ReportTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} sortable {...props} />,
  );
}

const vehicles = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent)
    .filter((text) => ROWS.some((row) => row.id === text));
const header = (name: string) => screen.getByRole("columnheader", { name });
const AS_GIVEN = ["CAB-10", "CAB-9", "CAA-1", "NB-1"];

afterEach(() => vi.restoreAllMocks());

describe("narrow", () => {
  test("has no sort control and claims no order, even where the report has a default", () => {
    layOutAt(479);
    renderTable({ defaultSort: { key: "profit", direction: "descending" }, totalLabel: "All" });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(header("Profit")).not.toHaveAttribute("aria-sort");
    expect(vehicles()).toEqual(AS_GIVEN);
    expect(screen.queryByText("All")).not.toBeInTheDocument();
  });

  test("a table that did not ask to be sortable stays plain at any width", () => {
    layOutAt(1000);
    renderTable({ sortable: false });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("wide", () => {
  test("money sorts by amount with not-available last both ways, then returns to the report's order", async () => {
    layOutAt(480);
    const user = userEvent.setup();
    renderTable();
    expect(vehicles()).toEqual(AS_GIVEN);
    expect(header("Profit")).toHaveAttribute("aria-sort", "none");

    const press = () => user.click(screen.getByRole("button", { name: "Profit" }));
    await press();
    expect(header("Profit")).toHaveAttribute("aria-sort", "descending");
    expect(vehicles()).toEqual(["CAA-1", "CAB-10", "NB-1", "CAB-9"]);
    await press();
    expect(header("Profit")).toHaveAttribute("aria-sort", "ascending");
    expect(vehicles()).toEqual(["NB-1", "CAB-10", "CAA-1", "CAB-9"]);
    // Still said in words, not an empty cell or a zero.
    expect(screen.getByLabelText("Not available: no closing odometer")).toBeInTheDocument();
    await press();
    expect(header("Profit")).toHaveAttribute("aria-sort", "none");
    expect(vehicles()).toEqual(AS_GIVEN);
  });

  test("registrations sort as a person counts: 9 before 10", async () => {
    layOutAt(1000);
    renderTable();
    await userEvent.click(screen.getByRole("button", { name: "Vehicle" }));
    expect(vehicles()).toEqual(["CAA-1", "CAB-9", "CAB-10", "NB-1"]);
  });

  test("the paper form is wide whatever the width, in the report's own order, with nothing to press", () => {
    layOutAt(320);
    renderTable({
      paper: true,
      defaultSort: { key: "vehicle", direction: "ascending" },
      totalLabel: "All vehicles",
      card: () => <p>a phone card</p>,
    });
    expect(vehicles()).toEqual(AS_GIVEN);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(header("Profit")).not.toHaveAttribute("aria-sort");
    expect(screen.queryByText("a phone card")).not.toBeInTheDocument();
    expect(screen.getByRole("row", { name: /All vehicles/ })).toBeInTheDocument();
  });

  test("a total with an unknown addend is not available, not the sum of the rest", () => {
    layOutAt(1000);
    renderTable({ totalLabel: "All vehicles" });
    const total = screen.getByRole("row", { name: /All vehicles/ });
    expect(within(total).getByLabelText("Not available: no closing odometer")).toBeInTheDocument();
    expect(within(total).queryByText(/Rs/)).not.toBeInTheDocument();
  });

  test("a total of known amounts adds up", () => {
    layOutAt(1000);
    renderTable({ rows: ROWS.filter((row) => row.profit !== null), totalLabel: "All vehicles" });
    expect(screen.getByRole("row", { name: /All vehicles/ })).toHaveTextContent("Rs 11,959");
  });

  test("a row's own lines travel with it, right beneath it, whichever way it is sorted", async () => {
    layOutAt(1000);
    renderTable({
      detail: (row) =>
        row.id === "NB-1"
          ? [{ key: "late", text: "Brake repair", amounts: { profit: 850n as Minor } }]
          : [],
    });
    const rowAfterNb1 = () => screen.getByRole("cell", { name: "NB-1" }).closest("tr")?.nextSibling;
    for (let presses = 0; presses < 3; presses += 1) {
      expect(rowAfterNb1()).toHaveTextContent("Brake repair");
      expect(rowAfterNb1()).toHaveTextContent("Rs 8.50");
      await userEvent.click(screen.getByRole("button", { name: "Profit" }));
    }
  });
});
