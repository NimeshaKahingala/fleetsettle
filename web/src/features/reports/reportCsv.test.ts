import type { Minor } from "@fleetsettle/shared";
import { expect, test } from "vitest";
import { reportFileStem, toCsv, toFileTable } from "./reportCsv.js";
import type { ReportFileColumn } from "./ReportTable.js";

// The rules for one cell (quoting, the formula guard, figures) are tested where they live:
// `packages/shared/src/csv.test.ts`. What stays here is the file as this client writes it.

test("the file is marked as UTF-8 and ends every row, the last included, with CRLF", () => {
  expect(toCsv({ headers: ["A", "B"], rows: [["x", { number: "1" }]] })).toBe(
    "\uFEFFA,B\r\nx,1\r\n",
  );
});

test("a heading is guarded and quoted like any other cell", () => {
  expect(toCsv({ headers: ["With drivers, as advances (Rs)"], rows: [] })).toBe(
    '\uFEFF"With drivers, as advances (Rs)"\r\n',
  );
});

interface Row {
  name: string;
  amount: Minor | null;
}

const COLUMNS: ReportFileColumn<Row>[] = [
  { key: "name", header: "Name", text: (row) => row.name },
  {
    key: "amount",
    header: "Spent",
    money: (row) => row.amount,
    unavailable: "no closing odometer",
  },
  { key: "days", header: "Idle", figure: () => null, unavailable: "not known", unit: "days" },
];

test("zero is 0.00 and unknown is the screen's own reason, never a zero or a blank", () => {
  const { headers, rows } = toFileTable({
    columns: COLUMNS,
    rows: [
      { name: "a", amount: 0n as Minor },
      { name: "b", amount: null },
      { name: "c", amount: 999_999_999_999_999n as Minor },
    ],
  });
  expect(headers).toEqual(["Name", "Spent (Rs)", "Idle (days)"]);
  expect(rows).toEqual([
    ["a", { number: "0.00" }, "not known"],
    ["b", "no closing odometer", "not known"],
    ["c", { number: "9999999999999.99" }, "not known"],
  ]);
});

test("a row's lines stand alone and stay out of the column their parent is summed in", () => {
  const { headers, rows } = toFileTable({
    columns: COLUMNS.slice(0, 2),
    rows: [{ name: "=BUS", amount: 900n as Minor }],
    detail: () => [
      { key: "note", text: "Heads the rest", heading: true },
      {
        key: "late",
        text: "Repair",
        amounts: { amount: -850n as Minor },
        belongsTo: "2026-10-01",
      },
      { key: "remark", text: "Nothing else" },
    ],
    detailColumns: ["amount"],
    detailMonths: true,
  });
  expect(headers).toEqual(["Name", "Line", "Spent (Rs)", "Included in spent (Rs)", "Belongs to"]);
  expect(rows).toEqual([
    ["=BUS", "Name", { number: "9.00" }, "", ""],
    ["=BUS", "Repair", "", { number: "-8.50" }, "2026-10-01"],
    ["=BUS", "Nothing else", "", "", ""],
  ]);
});

test("a file name is plain ASCII, and leaves out what cannot be", () => {
  expect(reportFileStem("Who is overdue, and by how long", "2026-11-30")).toBe(
    "fleetsettle-who-is-overdue-and-by-how-long-2026-11-30",
  );
  expect(reportFileStem("Lost days", "ශ්‍රී 12/..", undefined, "2026-11-30")).toBe(
    "fleetsettle-lost-days-12-2026-11-30",
  );
});
