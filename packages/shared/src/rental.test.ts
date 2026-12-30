import { expect, test } from "vitest";
import { neverRan } from "./rental.js";

test.each([
  ["cancelled before it started", "closed", "2027-07-17", true],
  ["closed on its first day", "closed", "2027-07-18", false],
  ["closed with no last day on record", "closed", null, false],
  ["running, from before an end date was checked", "active", "2027-07-17", false],
])("a rental %s", (_name, status, endDate, expected) => {
  expect(neverRan({ status, startDate: "2027-07-18", endDate })).toBe(expected);
});
