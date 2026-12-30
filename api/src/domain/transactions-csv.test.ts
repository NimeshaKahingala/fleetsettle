import { expect, test } from "vitest";
import type { TransactionRow } from "../queries/reports.js";
import { transactionsCsv } from "./reports.js";

const row = (over: Partial<TransactionRow>): TransactionRow => ({
  date: "2026-03-15",
  vehicleId: "v",
  registration: "WP CAB-1234",
  kind: "rent",
  direction: "in",
  amountMinor: 50_000n,
  belongsToPeriodStart: null,
  ...over,
});

const linesOf = (rows: TransactionRow[]) => transactionsCsv(rows).split("\r\n").slice(1, -1);

test("GAP-270: the response's first bytes are the UTF-8 mark, there once", async () => {
  const bytes = new Uint8Array(await new Response(transactionsCsv([row({})])).arrayBuffer());
  expect([...bytes.slice(0, 7)]).toEqual([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("Date")]);
});

test("the columns, oldest first, amounts as plain decimals", () => {
  expect(
    transactionsCsv([
      row({}),
      row({
        date: "2026-01-05",
        registration: null,
        kind: "office",
        direction: "out",
        amountMinor: 2_550n,
        belongsToPeriodStart: "2025-12-01",
      }),
    ]),
  ).toBe(
    "\uFEFFDate,Vehicle,Type,Direction,Amount (Rs),Belongs to\r\n" +
      "2026-01-05,,Office,Out,25.50,2025-12-01\r\n" +
      "2026-03-15,WP CAB-1234,Rent,In,500.00,\r\n",
  );
});

test.each([
  ["=1+1", "'=1+1"],
  ["＝1+1", "'＝1+1"],
  ["＋1", "'＋1"],
  ["－1", "'－1"],
  ["＠SUM(A1)", "'＠SUM(A1)"],
  [" =1+1", "' =1+1"],
  ["ශ්‍රී 1234", "ශ්‍රී 1234"],
  ["தமிழ் 1234", "தமிழ் 1234"],
])("GAP-270: a registration %j is safe to open", (registration, field) => {
  expect(linesOf([row({ registration })])).toEqual([`2026-03-15,${field},Rent,In,500.00,`]);
});

test("GAP-270: a minus on an amount is a figure, never a formula", () => {
  expect(linesOf([row({ amountMinor: -50_000n })])).toEqual([
    "2026-03-15,WP CAB-1234,Rent,In,-500.00,",
  ]);
});
