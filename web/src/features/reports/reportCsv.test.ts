import type { Minor } from "@fleetsettle/shared";
import { describe, expect, test } from "vitest";
import { reportFileStem, toCsv, toFileTable, type FileCell } from "./reportCsv.js";
import type { ReportFileColumn } from "./ReportTable.js";

/** One cell as it lies in the file, without the mark and the line ends around it. */
const written = (cell: FileCell) =>
  toCsv({ headers: ["H"], rows: [[cell]] }).slice("\uFEFFH\r\n".length, -"\r\n".length);

describe("a cell", () => {
  test.each([
    ["plain", "plain"],
    ["Repairs, tyres", '"Repairs, tyres"'],
    ['the "big" bus', '"the ""big"" bus"'],
    ["two\nlines", '"two\nlines"'],
    ["two\r\nlines", '"two\r\nlines"'],
    ["", ""],
    ["Kamal = driver", "Kamal = driver"],
    [" Kamal", " Kamal"],
    ["නිමල් පෙරේරා", "නිමල් පෙරේරා"],
    ["சுனில், பெர்னாண்டோ", '"சுனில், பெர்னாண்டோ"'],
  ])("quotes %j only where it must", (words, field) => {
    expect(written(words)).toBe(field);
  });

  test.each([
    ["=1+1", "'=1+1"],
    ["+94771234567", "'+94771234567"],
    ["-2+3", "'-2+3"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\t=1+1", "'\t=1+1"],
    ["\r=1+1", '"\'\r=1+1"'],
    ["\n=1+1", '"\'\n=1+1"'],
    ['=HYPERLINK("http://x","y")', '"\'=HYPERLINK(""http://x"",""y"")"'],
    [" =1+1", "' =1+1"],
    ["\u00A0\t @SUM(A1)", "'\u00A0\t @SUM(A1)"],
    ["＝1+1", "'＝1+1"],
    ["＋1", "'＋1"],
    ["－1", "'－1"],
    [" ＠SUM(A1)", "' ＠SUM(A1)"],
  ])("%j typed by a person never runs as a formula", (words, field) => {
    expect(written(words)).toBe(field);
  });

  test("a figure this app wrote stays a number, a minus included", () => {
    expect(written({ number: "-3000.00" })).toBe("-3000.00");
    expect(written({ number: "0.00" })).toBe("0.00");
  });

  test("only digits pass as a number, whatever a column calls itself", () => {
    expect(written({ number: "-1+cmd|' /C calc'!A0" })).toBe("'-1+cmd|' /C calc'!A0");
  });
});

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
