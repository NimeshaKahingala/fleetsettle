import { expect, test } from "vitest";
import { hasUnusableId } from "./addressIds.js";

const HOSTILE = [
  "../d2",
  "..",
  ".",
  "",
  "d2/archive",
  "..\\d2",
  "%2e%2e%2fd2",
  "%zz",
  "d2?from=2026-01-01",
  "d2&periodId=p1",
  "d2#x",
  "d2;x",
  "d 2",
  "d2\n",
  "d2\u0000",
  "ｄ2",
];

test.each(HOSTILE)("a param of %j is unusable", (id) => {
  expect(hasUnusableId({ driverId: id }, {})).toBe(true);
});

test.each(HOSTILE.filter((id) => id !== ""))("a search id of %j is unusable", (id) => {
  expect(hasUnusableId({}, { vehicleId: id })).toBe(true);
});

/** The router reads `?periodId=5` as a number, `[1]` as a list and `null` as null. */
test.each([[5], [null], [["p1"]], [{ a: 1 }], [true]])("a search id of %j is unusable", (id) => {
  expect(hasUnusableId({}, { periodId: id })).toBe(true);
});

test.each(["0198c0de-7a11-7000-8000-00000000d002", "0198C0DE-7A11-7000-8000-00000000D002", "d2"])(
  "%s is usable",
  (id) => {
    expect(hasUnusableId({ driverId: id }, { periodId: id })).toBe(false);
  },
);

test("one bad id among good ones is enough", () => {
  expect(hasUnusableId({ vehicleId: "v1" }, { periodId: "../p1" })).toBe(true);
});

test("an empty or missing search id is left out, and other keys are not ids", () => {
  expect(hasUnusableId({}, { periodId: "", vehicleId: undefined })).toBe(false);
  expect(hasUnusableId({}, { startDate: "2026-12-01", utm_source: "a/b" })).toBe(false);
});
