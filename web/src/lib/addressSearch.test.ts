import { expect, test } from "vitest";
import { addressChoice, addressDates, addressIds } from "./addressSearch.js";

test.each([
  "x",
  "",
  "2026-13-45",
  "2026-02-30",
  "2026-1-1",
  "2026-01-01(&vehicleId=v9",
  "2026-01-01&periodId=p9",
  "2026-01-01T00:00:00Z",
  "2026-01-01\n",
  " 2026-01-01",
  2026,
  null,
  undefined,
  ["2026-01-01"],
])("%j is not a date, and the key is still named", (raw) => {
  // `toStrictEqual`: a missing key is the fault this exists to prevent.
  expect(addressDates({ from: raw }, "from")).toStrictEqual({ from: undefined });
});

test("every key asked for is named, and nothing else is", () => {
  expect(addressDates({ from: "2028-02-29", other: "x" }, "from", "to")).toStrictEqual({
    from: "2028-02-29",
    to: undefined,
  });
});

test.each([undefined, null, ""])("an id of %j is absent, and named", (raw) => {
  expect(addressIds({ periodId: raw }, "periodId")).toStrictEqual({ periodId: undefined });
});

test("an id is kept as typed, and a value that is not text is left for the shell to refuse", () => {
  expect(addressIds({ periodId: "../p1" }, "periodId")).toStrictEqual({ periodId: "../p1" });
  expect(addressIds({ periodId: 5, vehicleId: ["v1"] }, "periodId", "vehicleId")).toStrictEqual({});
});

test.each([
  [12, 12],
  [6, 6],
  [7, undefined],
  ["12", undefined],
  [[12], undefined],
  [null, undefined],
  [undefined, undefined],
])("months=%j reads as %j, and the key is still named", (raw, months) => {
  expect(addressChoice({ months: raw }, "months", [6, 12])).toStrictEqual({ months });
});
