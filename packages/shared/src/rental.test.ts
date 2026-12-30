import { expect, test } from "vitest";
import { isAfterRentalEnded, neverRan } from "./rental.js";

test.each([
  ["cancelled before it started", "closed", "2027-07-17", true],
  ["closed on its first day", "closed", "2027-07-18", false],
  ["closed with no last day on record", "closed", null, false],
  ["running, from before an end date was checked", "active", "2027-07-17", false],
])("a rental %s", (_name, status, endDate, expected) => {
  expect(neverRan({ status, startDate: "2027-07-18", endDate })).toBe(expected);
});

test.each([
  ["the day after a rental being closed", "closing", "2027-07-18", "2027-07-19", true],
  ["the day after a closed one", "closed", "2027-07-18", "2027-07-19", true],
  ["its own last day", "closed", "2027-07-18", "2027-07-18", false],
  ["past the agreed last day of one still running", "active", "2027-07-18", "2027-07-19", false],
  ["closed with no last day on record", "closed", null, "2027-07-19", false],
])("%s", (_name, status, endDate, date, expected) => {
  expect(isAfterRentalEnded({ status, endDate }, date)).toBe(expected);
});
