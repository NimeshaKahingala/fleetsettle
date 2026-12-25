import type { Minor } from "@fleetsettle/shared";
import { describe, expect, test } from "vitest";
import { nextSort, sortRows, sumOrNotAvailable, type SortValue } from "./reportSort.js";

const money = (value: bigint | null): SortValue => ({
  kind: "money",
  value: value as Minor | null,
});
const sorted = (values: SortValue[], direction: "ascending" | "descending") =>
  sortRows(values, (v) => v, direction).map((v) => v.value);

describe("sortRows", () => {
  test("money is compared exactly, past where a Number would tie and where digits would mislead", () => {
    // Number(9007199254740993n) === 9007199254740992, and "900" > "12000" as text.
    const values = [9007199254740993n, 900n, 9007199254740992n, -50n, 12000n].map(money);
    expect(sorted(values, "ascending")).toEqual([
      -50n,
      900n,
      12000n,
      9007199254740992n,
      9007199254740993n,
    ]);
  });

  test("not available is last in both directions, and never treated as zero", () => {
    const values = [money(null), money(500n), money(0n), money(-500n)];
    expect(sorted(values, "ascending")).toEqual([-500n, 0n, 500n, null]);
    expect(sorted(values, "descending")).toEqual([500n, 0n, -500n, null]);
  });

  test("dates order by day, not by the text a reader sees", () => {
    // Displayed "9 Nov 2026", "12 Jan 2026", "30 Sep 2026".
    const values = ["2026-11-09", "2026-01-12", "2026-09-30"].map((value): SortValue => ({
      kind: "date",
      value,
    }));
    expect(sorted(values, "ascending")).toEqual(["2026-01-12", "2026-09-30", "2026-11-09"]);
  });

  test("ties keep the report's own order in both directions, and the input is untouched", () => {
    const rows = [
      { id: "a", v: 5n },
      { id: "b", v: 5n },
      { id: "c", v: 9n },
    ];
    const by = (row: (typeof rows)[number]) => money(row.v);
    expect(sortRows(rows, by, "ascending").map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(sortRows(rows, by, "descending").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

test("nextSort: natural direction, then the reverse, then the report's own order", () => {
  const first = nextSort(null, "profit", "money");
  expect(first).toEqual({ key: "profit", direction: "descending" });
  const second = nextSort(first, "profit", "money");
  expect(second).toEqual({ key: "profit", direction: "ascending" });
  expect(nextSort(second, "profit", "money")).toBeNull();
  expect(nextSort(second, "who", "text")).toEqual({ key: "who", direction: "ascending" });
});

test("sumOrNotAvailable: one unknown addend makes the total unknown, and none at all is zero", () => {
  expect(sumOrNotAvailable([1n as Minor, 2n as Minor])).toBe(3n);
  expect(sumOrNotAvailable([1n as Minor, null, 2n as Minor])).toBeNull();
  expect(sumOrNotAvailable([])).toBe(0n);
});
